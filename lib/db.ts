import "server-only";
import sql from "mssql";
import { addMonths, money } from "./format";
import { buildRefundPlan, firstInvoice, nowIso, type RefundLine } from "./rules";
import { AUTH_TABLES } from "./auth-schema";

/**
 * Conexão com o SQL Server (pacote mssql/tedious). Mesmo banco e mesmas
 * tabelas do gerenciador_cartoes_sqlserver.py — os dois podem rodar juntos.
 *
 * Configure no arquivo .env.local:
 *   CARTOES_SQL_SERVER    ex.: 192.168.1.189  ou  SERVIDOR\INSTANCIA
 *   CARTOES_SQL_PORT      opcional (padrão 1433; ignorado se houver instância)
 *   CARTOES_SQL_DATABASE  ex.: CartoesDB
 *   CARTOES_SQL_USER / CARTOES_SQL_PASSWORD  (autenticação SQL Server)
 */

export class UserError extends Error {}

export type Card = { id: number; name: string; owner: string; due_day: number };
export type PurchaseStatus = "active" | "partial" | "cancelled";

export type Purchase = {
  id: number;
  purchase_date: string;
  card: string;
  description: string;
  responsible: string;
  total_cents: number;
  installments_count: number;
  status: PurchaseStatus;
  paid_count: number;
  cancelled_count: number;
  credit_cents: number;
  refunded: boolean;
};

export type InvoiceRow = {
  id: number;
  card: string;
  description: string;
  responsible: string;
  installment_number: number;
  installments_count: number;
  amount_cents: number;
  paid: boolean;
  purchase_date: string;
  refunded: boolean;
};

export type InvoiceCredit = {
  id: number;
  card: string;
  description: string;
  responsible: string;
  amount_cents: number;
  purchase_date: string;
};

export type Installment = {
  id: number;
  installment_number: number;
  invoice_year: number;
  invoice_month: number;
  amount_cents: number;
  paid: boolean;
  cancelled: boolean;
};

export type Cancellation = {
  id: number;
  cancelled_at: string;
  cancelled_by: string;
  scope: "total" | "parcial";
  installments_count: number;
  amount_cents: number;
  reason: string;
  reverted_at: string | null;
  reverted_by: string | null;
};

export type Credit = {
  id: number;
  invoice_year: number;
  invoice_month: number;
  amount_cents: number;
  description: string;
  created_by: string;
  created_at: string;
  removed_by: string | null;
  removed_at: string | null;
  refund_id: number | null;
};

export type Refund = {
  id: number;
  amount_cents: number;
  reason: string;
  created_by: string;
  created_at: string;
};

function buildConfig(): sql.config {
  const rawServer = process.env.CARTOES_SQL_SERVER || "localhost";
  const [server, instanceName] = rawServer.split("\\");
  const user = process.env.CARTOES_SQL_USER;
  if (!user) {
    throw new Error(
      "Defina CARTOES_SQL_USER e CARTOES_SQL_PASSWORD no arquivo .env.local."
    );
  }
  return {
    server,
    port: instanceName ? undefined : Number(process.env.CARTOES_SQL_PORT || 1433),
    database: process.env.CARTOES_SQL_DATABASE || "CartoesDB",
    user,
    password: process.env.CARTOES_SQL_PASSWORD || "",
    options: {
      encrypt: true,
      trustServerCertificate: true,
      instanceName: instanceName || undefined,
    },
    pool: { max: 10, min: 0, idleTimeoutMillis: 30000 },
  };
}

// Mantém um único pool entre recarregamentos do servidor de desenvolvimento.
const globalForDb = globalThis as unknown as { cartoesPool?: Promise<sql.ConnectionPool> };

export function getPool(): Promise<sql.ConnectionPool> {
  if (!globalForDb.cartoesPool) {
    globalForDb.cartoesPool = (async () => {
      const pool = await new sql.ConnectionPool(buildConfig()).connect();
      await runInTransaction(pool, [...CREATE_TABLES, ...MIGRATIONS, ...AUTH_TABLES]);
      return pool;
    })().catch((err) => {
      globalForDb.cartoesPool = undefined; // permite nova tentativa
      throw err;
    });
  }
  return globalForDb.cartoesPool;
}

async function runInTransaction(pool: sql.ConnectionPool, statements: string[]) {
  await withTransaction(pool, async (tx) => {
    for (const statement of statements) {
      await new sql.Request(tx).batch(statement);
    }
  });
}

async function withTransaction<T>(
  pool: sql.ConnectionPool,
  fn: (tx: sql.Transaction) => Promise<T>
): Promise<T> {
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const result = await fn(tx);
    await tx.commit();
    return result;
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  }
}

// ----------------------------------------------------------------- esquema
// Idêntico ao create_tables/migrate do Python (mesmos nomes de constraints).
const CREATE_TABLES = [
  `IF OBJECT_ID(N'dbo.cards', N'U') IS NULL
   BEGIN
     CREATE TABLE dbo.cards (
       id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
       name NVARCHAR(150) NOT NULL,
       owner NVARCHAR(150) NOT NULL,
       due_day INT NOT NULL CHECK (due_day BETWEEN 1 AND 31)
     )
   END`,
  `IF OBJECT_ID(N'dbo.purchases', N'U') IS NULL
   BEGIN
     CREATE TABLE dbo.purchases (
       id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
       card_id INT NOT NULL,
       purchase_date VARCHAR(10) NOT NULL,
       total_cents BIGINT NOT NULL,
       installments_count INT NOT NULL,
       description NVARCHAR(300) NOT NULL,
       responsible NVARCHAR(150) NOT NULL,
       status NVARCHAR(20) NOT NULL
         CONSTRAINT DF_purchases_status DEFAULT ('active'),
       cancelled_at VARCHAR(19) NULL,
       CONSTRAINT FK_purchases_cards
         FOREIGN KEY (card_id) REFERENCES dbo.cards(id)
     )
   END`,
  `IF OBJECT_ID(N'dbo.installments', N'U') IS NULL
   BEGIN
     CREATE TABLE dbo.installments (
       id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
       purchase_id INT NOT NULL,
       installment_number INT NOT NULL,
       amount_cents BIGINT NOT NULL,
       invoice_year INT NOT NULL,
       invoice_month INT NOT NULL,
       paid BIT NOT NULL CONSTRAINT DF_installments_paid DEFAULT (0),
       cancelled BIT NOT NULL CONSTRAINT DF_installments_cancelled DEFAULT (0),
       cancellation_id INT NULL,
       CONSTRAINT FK_installments_purchases
         FOREIGN KEY (purchase_id) REFERENCES dbo.purchases(id) ON DELETE CASCADE,
       CONSTRAINT UQ_installments_purchase_number
         UNIQUE (purchase_id, installment_number)
     )
   END`,
  `IF OBJECT_ID(N'dbo.cancellations', N'U') IS NULL
   BEGIN
     CREATE TABLE dbo.cancellations (
       id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
       purchase_id INT NOT NULL,
       scope NVARCHAR(20) NOT NULL,
       installments_count INT NOT NULL,
       amount_cents BIGINT NOT NULL,
       reason NVARCHAR(500) NOT NULL,
       cancelled_by NVARCHAR(150) NOT NULL,
       cancelled_at VARCHAR(19) NOT NULL,
       reverted_by NVARCHAR(150) NULL,
       reverted_at VARCHAR(19) NULL,
       CONSTRAINT FK_cancellations_purchases
         FOREIGN KEY (purchase_id) REFERENCES dbo.purchases(id)
     )
   END`,
  `IF OBJECT_ID(N'dbo.refunds', N'U') IS NULL
   BEGIN
     CREATE TABLE dbo.refunds (
       id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
       purchase_id INT NOT NULL,
       amount_cents BIGINT NOT NULL,
       reason NVARCHAR(500) NOT NULL,
       created_by NVARCHAR(150) NOT NULL,
       created_at VARCHAR(19) NOT NULL,
       reverted_by NVARCHAR(150) NULL,
       reverted_at VARCHAR(19) NULL,
       CONSTRAINT FK_refunds_purchases
         FOREIGN KEY (purchase_id) REFERENCES dbo.purchases(id)
     )
   END`,
  `IF OBJECT_ID(N'dbo.credits', N'U') IS NULL
   BEGIN
     CREATE TABLE dbo.credits (
       id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
       purchase_id INT NOT NULL,
       invoice_year INT NOT NULL,
       invoice_month INT NOT NULL,
       amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
       description NVARCHAR(300) NOT NULL,
       created_by NVARCHAR(150) NOT NULL,
       created_at VARCHAR(19) NOT NULL,
       removed_by NVARCHAR(150) NULL,
       removed_at VARCHAR(19) NULL,
       refund_id INT NULL,
       CONSTRAINT FK_credits_purchases
         FOREIGN KEY (purchase_id) REFERENCES dbo.purchases(id)
     )
   END`,
];

const MIGRATIONS = [
  `IF COL_LENGTH('dbo.purchases', 'status') IS NULL
     ALTER TABLE dbo.purchases ADD status NVARCHAR(20)
       NOT NULL CONSTRAINT DF_purchases_status_migration
       DEFAULT ('active') WITH VALUES;

   IF COL_LENGTH('dbo.purchases', 'cancelled_at') IS NULL
     ALTER TABLE dbo.purchases ADD cancelled_at VARCHAR(19) NULL;

   IF COL_LENGTH('dbo.installments', 'cancelled') IS NULL
     ALTER TABLE dbo.installments ADD cancelled BIT
       NOT NULL CONSTRAINT DF_installments_cancelled_migration
       DEFAULT (0) WITH VALUES;`,
  `IF COL_LENGTH('dbo.installments', 'cancellation_id') IS NULL
     ALTER TABLE dbo.installments ADD cancellation_id INT NULL;`,
  `IF OBJECT_ID(N'dbo.FK_installments_cancellations', N'F') IS NULL
     ALTER TABLE dbo.installments ADD CONSTRAINT FK_installments_cancellations
       FOREIGN KEY (cancellation_id) REFERENCES dbo.cancellations(id);`,
  `IF COL_LENGTH('dbo.credits', 'refund_id') IS NULL
     ALTER TABLE dbo.credits ADD refund_id INT NULL;`,
  `IF OBJECT_ID(N'dbo.FK_credits_refunds', N'F') IS NULL
     ALTER TABLE dbo.credits ADD CONSTRAINT FK_credits_refunds
       FOREIGN KEY (refund_id) REFERENCES dbo.refunds(id);`,
  // Cancelamentos da versão antiga não têm histórico: cria um por compra.
  `INSERT INTO dbo.cancellations(purchase_id, scope, installments_count,
       amount_cents, reason, cancelled_by, cancelled_at)
   SELECT p.id, 'total',
          (SELECT COUNT(*) FROM dbo.installments i
            WHERE i.purchase_id = p.id AND i.cancelled = 1 AND i.cancellation_id IS NULL),
          (SELECT COALESCE(SUM(i.amount_cents), 0) FROM dbo.installments i
            WHERE i.purchase_id = p.id AND i.cancelled = 1 AND i.cancellation_id IS NULL),
          N'Cancelamento feito antes do histórico de cancelamentos',
          N'(versão anterior)',
          COALESCE(p.cancelled_at, CONVERT(VARCHAR(19), GETDATE(), 126))
   FROM dbo.purchases p
   WHERE EXISTS (SELECT 1 FROM dbo.installments i
                  WHERE i.purchase_id = p.id AND i.cancelled = 1
                    AND i.cancellation_id IS NULL);

   UPDATE i
      SET cancellation_id = (SELECT MAX(c.id) FROM dbo.cancellations c
                              WHERE c.purchase_id = i.purchase_id)
     FROM dbo.installments i
    WHERE i.cancelled = 1 AND i.cancellation_id IS NULL;`,
];

// BIGINT chega do driver como string; converte para número.
const num = (v: unknown) => Number(v);

const REFUNDED_SQL = `CASE WHEN EXISTS (SELECT 1 FROM dbo.refunds r
                             WHERE r.purchase_id = p.id AND r.reverted_at IS NULL)
                       THEN CAST(1 AS BIT) ELSE CAST(0 AS BIT) END`;

function requireText(value: string | undefined | null, message: string, max: number): string {
  const text = String(value ?? "").trim();
  if (!text) throw new UserError(message);
  return text.slice(0, max);
}

/** Nome gravado no histórico: vem da sessão (usuário logado), nunca do navegador. */
export function requireUser(user: string | undefined | null): string {
  return requireText(user, "Usuário da sessão não identificado.", 150);
}

// ------------------------------------------------------------------ cartões
export async function listCards(): Promise<Card[]> {
  const pool = await getPool();
  const r = await pool.request().query(
    "SELECT id, name, owner, due_day FROM dbo.cards ORDER BY name"
  );
  return r.recordset as Card[];
}

export async function getCard(id: number): Promise<Card | null> {
  const pool = await getPool();
  const r = await pool
    .request()
    .input("id", sql.Int, id)
    .query("SELECT id, name, owner, due_day FROM dbo.cards WHERE id = @id");
  return (r.recordset[0] as Card) ?? null;
}

export async function addCard(name: string, owner: string, dueDay: number) {
  const pool = await getPool();
  await pool
    .request()
    .input("name", sql.NVarChar(150), name)
    .input("owner", sql.NVarChar(150), owner)
    .input("due", sql.Int, dueDay)
    .query("INSERT INTO dbo.cards(name, owner, due_day) VALUES (@name, @owner, @due)");
}

// ------------------------------------------------------------------ compras
export async function addPurchase(p: {
  cardId: number;
  purchaseDate: string; // YYYY-MM-DD
  totalCents: number;
  count: number;
  description: string;
  responsible: string;
}) {
  const pool = await getPool();
  await withTransaction(pool, async (tx) => {
    const cardRes = await new sql.Request(tx)
      .input("id", sql.Int, p.cardId)
      .query("SELECT due_day FROM dbo.cards WHERE id = @id");
    const card = cardRes.recordset[0];
    if (!card) throw new UserError("Cartão não encontrado.");

    const [year, month] = firstInvoice(card.due_day);
    const base = Math.floor(p.totalCents / p.count);
    const remainder = p.totalCents % p.count;

    const ins = await new sql.Request(tx)
      .input("card_id", sql.Int, p.cardId)
      .input("purchase_date", sql.VarChar(10), p.purchaseDate)
      .input("total_cents", sql.BigInt, p.totalCents)
      .input("count", sql.Int, p.count)
      .input("description", sql.NVarChar(300), p.description)
      .input("responsible", sql.NVarChar(150), p.responsible)
      .query(`
        INSERT INTO dbo.purchases(card_id, purchase_date, total_cents,
                                  installments_count, description, responsible)
        OUTPUT INSERTED.id
        VALUES (@card_id, @purchase_date, @total_cents, @count, @description, @responsible)
      `);
    const purchaseId = ins.recordset[0].id as number;

    for (let i = 0; i < p.count; i++) {
      const amount = base + (i < remainder ? 1 : 0);
      const [iy, im] = addMonths(year, month, i);
      await new sql.Request(tx)
        .input("pid", sql.Int, purchaseId)
        .input("n", sql.Int, i + 1)
        .input("amount", sql.BigInt, amount)
        .input("y", sql.Int, iy)
        .input("m", sql.Int, im)
        .query(`
          INSERT INTO dbo.installments(purchase_id, installment_number,
            amount_cents, invoice_year, invoice_month)
          VALUES (@pid, @n, @amount, @y, @m)
        `);
    }
  });
}

export async function listPurchases(cardId: number | null, includeCancelled: boolean): Promise<Purchase[]> {
  const pool = await getPool();
  const req = pool.request();
  let q = `
    SELECT p.id, p.purchase_date, c.name AS card, p.description, p.responsible,
           p.total_cents, p.installments_count, p.status,
           (SELECT COUNT(*) FROM dbo.installments i
             WHERE i.purchase_id = p.id AND i.paid = 1) AS paid_count,
           (SELECT COUNT(*) FROM dbo.installments i
             WHERE i.purchase_id = p.id AND i.cancelled = 1) AS cancelled_count,
           (SELECT COALESCE(SUM(cr.amount_cents), 0) FROM dbo.credits cr
             WHERE cr.purchase_id = p.id AND cr.removed_at IS NULL) AS credit_cents,
           ${REFUNDED_SQL} AS refunded
    FROM dbo.purchases p
    JOIN dbo.cards c ON c.id = p.card_id
    WHERE 1 = 1`;
  if (cardId) {
    q += " AND c.id = @card_id";
    req.input("card_id", sql.Int, cardId);
  }
  if (!includeCancelled) q += " AND p.status <> 'cancelled'";
  q += " ORDER BY p.purchase_date DESC, p.id DESC";
  const r = await req.query(q);
  return r.recordset.map((row) => ({
    ...row,
    total_cents: num(row.total_cents),
    credit_cents: num(row.credit_cents),
  }));
}

async function purchaseInstallments(req: sql.Request, purchaseId: number): Promise<Installment[]> {
  const r = await req.input("pid", sql.Int, purchaseId).query(`
    SELECT id, installment_number, invoice_year, invoice_month,
           amount_cents, paid, cancelled
    FROM dbo.installments
    WHERE purchase_id = @pid
    ORDER BY installment_number
  `);
  return r.recordset.map((row) => ({ ...row, amount_cents: num(row.amount_cents) }));
}

export type PurchaseDetail = {
  purchase: {
    id: number;
    purchase_date: string;
    card: string;
    due_day: number;
    description: string;
    responsible: string;
    total_cents: number;
    installments_count: number;
    status: PurchaseStatus;
  };
  installments: Installment[];
  cancellations: Cancellation[];
  credits: Credit[];
  refund: Refund | null;
  /** Fatura aberta hoje para o cartão (padrão do estorno avulso). */
  openInvoice: [number, number];
  /** Lançamentos que o estorno da compra inteira geraria agora. */
  refundPlan: RefundLine[];
};

export async function getPurchaseDetail(purchaseId: number): Promise<PurchaseDetail | null> {
  const pool = await getPool();
  const pr = await pool.request().input("id", sql.Int, purchaseId).query(`
    SELECT p.id, p.purchase_date, c.name AS card, c.due_day, p.description,
           p.responsible, p.total_cents, p.installments_count, p.status
    FROM dbo.purchases p
    JOIN dbo.cards c ON c.id = p.card_id
    WHERE p.id = @id
  `);
  const row = pr.recordset[0];
  if (!row) return null;
  const purchase = { ...row, total_cents: num(row.total_cents) };

  const installments = await purchaseInstallments(pool.request(), purchaseId);

  const cr = await pool.request().input("id", sql.Int, purchaseId).query(`
    SELECT id, cancelled_at, cancelled_by, scope, installments_count,
           amount_cents, reason, reverted_at, reverted_by
    FROM dbo.cancellations WHERE purchase_id = @id ORDER BY id DESC
  `);
  const cancellations = cr.recordset.map((c) => ({ ...c, amount_cents: num(c.amount_cents) }));

  const crd = await pool.request().input("id", sql.Int, purchaseId).query(`
    SELECT id, invoice_year, invoice_month, amount_cents, description,
           created_by, created_at, removed_by, removed_at, refund_id
    FROM dbo.credits WHERE purchase_id = @id ORDER BY id DESC
  `);
  const credits = crd.recordset.map((c) => ({ ...c, amount_cents: num(c.amount_cents) }));

  const rf = await pool.request().input("id", sql.Int, purchaseId).query(`
    SELECT id, amount_cents, reason, created_by, created_at
    FROM dbo.refunds WHERE purchase_id = @id AND reverted_at IS NULL
  `);
  const refund = rf.recordset[0] ? { ...rf.recordset[0], amount_cents: num(rf.recordset[0].amount_cents) } : null;

  const openInvoice = firstInvoice(purchase.due_day);
  return {
    purchase,
    installments,
    cancellations,
    credits,
    refund,
    openInvoice,
    refundPlan: buildRefundPlan(purchase.description, purchase.installments_count,
      installments, openInvoice),
  };
}

// ----------------------------------------------------------- cancelamentos
async function hasActiveRefund(tx: sql.Transaction, purchaseId: number): Promise<boolean> {
  const r = await new sql.Request(tx).input("pid", sql.Int, purchaseId).query(
    "SELECT 1 AS x FROM dbo.refunds WHERE purchase_id = @pid AND reverted_at IS NULL"
  );
  return r.recordset.length > 0;
}

/**
 * Cancela parcelas pendentes e registra o cancelamento. installmentIds=null
 * cancela todas as pendentes. Parcelas pagas nunca são canceladas.
 */
export async function cancelInstallments(
  purchaseId: number,
  reasonInput: string,
  userInput: string,
  installmentIds: number[] | null
): Promise<number> {
  const reason = requireText(reasonInput, "Informe o motivo do cancelamento.", 500);
  const user = requireUser(userInput);
  const pool = await getPool();
  return withTransaction(pool, async (tx) => {
    const p = await new sql.Request(tx).input("id", sql.Int, purchaseId)
      .query("SELECT id FROM dbo.purchases WITH (UPDLOCK) WHERE id = @id");
    if (!p.recordset[0]) throw new UserError("Compra não encontrada.");
    if (await hasActiveRefund(tx, purchaseId)) {
      throw new UserError("Esta compra foi estornada. Desfaça o estorno da compra " +
        "antes de cancelar parcelas.");
    }

    const rows = await purchaseInstallments(new sql.Request(tx), purchaseId);
    let targets: Installment[];
    if (installmentIds === null) {
      targets = rows.filter((r) => !r.cancelled && !r.paid);
    } else {
      const wanted = new Set(installmentIds);
      targets = rows.filter((r) => wanted.has(r.id));
      if (targets.length !== wanted.size) throw new UserError("Parcela não pertence a esta compra.");
      if (targets.some((r) => r.cancelled)) {
        throw new UserError("Uma das parcelas selecionadas já está cancelada.");
      }
      if (targets.some((r) => r.paid)) {
        throw new UserError("Parcelas pagas não podem ser canceladas. Para devolver " +
          "um valor já pago, registre um estorno.");
      }
    }
    if (!targets.length) throw new UserError("Não há parcelas pendentes para cancelar.");

    const ids = new Set(targets.map((r) => r.id));
    const remaining = rows.filter((r) => !r.cancelled && !r.paid && !ids.has(r.id));
    const scope = remaining.length ? "parcial" : "total";

    const ins = await new sql.Request(tx)
      .input("pid", sql.Int, purchaseId)
      .input("scope", sql.NVarChar(20), scope)
      .input("count", sql.Int, targets.length)
      .input("amount", sql.BigInt, targets.reduce((s, r) => s + r.amount_cents, 0))
      .input("reason", sql.NVarChar(500), reason)
      .input("user", sql.NVarChar(150), user)
      .input("at", sql.VarChar(19), nowIso())
      .query(`
        INSERT INTO dbo.cancellations(purchase_id, scope, installments_count,
          amount_cents, reason, cancelled_by, cancelled_at)
        OUTPUT INSERTED.id
        VALUES (@pid, @scope, @count, @amount, @reason, @user, @at)
      `);
    const cancellationId = ins.recordset[0].id as number;

    const req = new sql.Request(tx).input("cid", sql.Int, cancellationId);
    const names = [...ids].map((id, i) => {
      req.input(`i${i}`, sql.Int, id);
      return `@i${i}`;
    });
    await req.query(
      `UPDATE dbo.installments SET cancelled = 1, cancellation_id = @cid
       WHERE id IN (${names.join(",")})`
    );
    await updatePurchaseStatus(tx, purchaseId);
    return targets.length;
  });
}

export async function revertCancellation(cancellationId: number, userInput: string) {
  const user = requireUser(userInput);
  const pool = await getPool();
  await withTransaction(pool, async (tx) => {
    const r = await new sql.Request(tx).input("id", sql.Int, cancellationId).query(
      "SELECT purchase_id, reverted_at FROM dbo.cancellations WITH (UPDLOCK) WHERE id = @id"
    );
    const row = r.recordset[0];
    if (!row) throw new UserError("Cancelamento não encontrado.");
    if (row.reverted_at) throw new UserError("Este cancelamento já foi desfeito.");

    await new sql.Request(tx).input("id", sql.Int, cancellationId).query(
      "UPDATE dbo.installments SET cancelled = 0, cancellation_id = NULL WHERE cancellation_id = @id"
    );
    await new sql.Request(tx)
      .input("id", sql.Int, cancellationId)
      .input("at", sql.VarChar(19), nowIso())
      .input("user", sql.NVarChar(150), user)
      .query("UPDATE dbo.cancellations SET reverted_at = @at, reverted_by = @user WHERE id = @id");
    await updatePurchaseStatus(tx, row.purchase_id);
  });
}

/** active: nada cancelado; partial: ainda há pendentes; cancelled: nenhuma pendente. */
async function updatePurchaseStatus(tx: sql.Transaction, purchaseId: number) {
  const r = await new sql.Request(tx).input("pid", sql.Int, purchaseId).query(`
    SELECT SUM(CASE WHEN cancelled = 1 THEN 1 ELSE 0 END) AS cancelled,
           SUM(CASE WHEN cancelled = 0 AND paid = 0 THEN 1 ELSE 0 END) AS pending
    FROM dbo.installments WHERE purchase_id = @pid
  `);
  const { cancelled, pending } = r.recordset[0];
  const status = !cancelled ? "active" : pending ? "partial" : "cancelled";
  await new sql.Request(tx)
    .input("pid", sql.Int, purchaseId)
    .input("status", sql.NVarChar(20), status)
    .query(`
      UPDATE dbo.purchases
         SET status = @status,
             cancelled_at = (SELECT MAX(c.cancelled_at) FROM dbo.cancellations c
                              WHERE c.purchase_id = @pid AND c.reverted_at IS NULL)
       WHERE id = @pid
    `);
}

// ------------------------------------------------------------------ estornos
async function activeCreditsTotal(tx: sql.Transaction, purchaseId: number): Promise<number> {
  const r = await new sql.Request(tx).input("pid", sql.Int, purchaseId).query(`
    SELECT COALESCE(SUM(amount_cents), 0) AS total FROM dbo.credits
    WHERE purchase_id = @pid AND removed_at IS NULL
  `);
  return num(r.recordset[0].total);
}

/** Estorna a compra inteira e retorna os lançamentos gerados. */
export async function refundPurchase(
  purchaseId: number,
  reasonInput: string,
  userInput: string,
  today?: Date
): Promise<RefundLine[]> {
  const reason = requireText(reasonInput, "Informe o motivo do estorno.", 500);
  const user = requireUser(userInput);
  const pool = await getPool();
  return withTransaction(pool, async (tx) => {
    const pr = await new sql.Request(tx).input("id", sql.Int, purchaseId).query(`
      SELECT p.description, p.installments_count, c.due_day
      FROM dbo.purchases p WITH (UPDLOCK)
      JOIN dbo.cards c ON c.id = p.card_id
      WHERE p.id = @id
    `);
    const purchase = pr.recordset[0];
    if (!purchase) throw new UserError("Compra não encontrada.");
    if (await hasActiveRefund(tx, purchaseId)) throw new UserError("Esta compra já foi estornada.");
    const existing = await activeCreditsTotal(tx, purchaseId);
    if (existing) {
      throw new UserError(`Esta compra já tem estornos avulsos (${money(existing)}). ` +
        "Exclua-os antes de estornar a compra inteira.");
    }
    const installments = await purchaseInstallments(new sql.Request(tx), purchaseId);
    const plan = buildRefundPlan(purchase.description, purchase.installments_count,
      installments, firstInvoice(purchase.due_day, today));
    if (!plan.length) throw new UserError("Não há parcelas ativas para estornar.");

    const createdAt = nowIso();
    const ins = await new sql.Request(tx)
      .input("pid", sql.Int, purchaseId)
      .input("amount", sql.BigInt, plan.reduce((s, p) => s + p.amount, 0))
      .input("reason", sql.NVarChar(500), reason)
      .input("user", sql.NVarChar(150), user)
      .input("at", sql.VarChar(19), createdAt)
      .query(`
        INSERT INTO dbo.refunds(purchase_id, amount_cents, reason, created_by, created_at)
        OUTPUT INSERTED.id
        VALUES (@pid, @amount, @reason, @user, @at)
      `);
    const refundId = ins.recordset[0].id as number;
    for (const item of plan) {
      await new sql.Request(tx)
        .input("pid", sql.Int, purchaseId)
        .input("y", sql.Int, item.year)
        .input("m", sql.Int, item.month)
        .input("amount", sql.BigInt, item.amount)
        .input("description", sql.NVarChar(300), item.description)
        .input("user", sql.NVarChar(150), user)
        .input("at", sql.VarChar(19), createdAt)
        .input("rid", sql.Int, refundId)
        .query(`
          INSERT INTO dbo.credits(purchase_id, invoice_year, invoice_month,
            amount_cents, description, created_by, created_at, refund_id)
          VALUES (@pid, @y, @m, @amount, @description, @user, @at, @rid)
        `);
    }
    return plan;
  });
}

/** Desfaz o estorno da compra: remove todos os créditos que ele gerou. */
export async function revertRefund(refundId: number, userInput: string) {
  const user = requireUser(userInput);
  const pool = await getPool();
  await withTransaction(pool, async (tx) => {
    const r = await new sql.Request(tx).input("id", sql.Int, refundId).query(
      "SELECT reverted_at FROM dbo.refunds WITH (UPDLOCK) WHERE id = @id"
    );
    const row = r.recordset[0];
    if (!row) throw new UserError("Estorno não encontrado.");
    if (row.reverted_at) throw new UserError("Este estorno já foi desfeito.");
    const at = nowIso();
    await new sql.Request(tx)
      .input("id", sql.Int, refundId)
      .input("at", sql.VarChar(19), at)
      .input("user", sql.NVarChar(150), user)
      .query(`UPDATE dbo.credits SET removed_at = @at, removed_by = @user
              WHERE refund_id = @id AND removed_at IS NULL`);
    await new sql.Request(tx)
      .input("id", sql.Int, refundId)
      .input("at", sql.VarChar(19), at)
      .input("user", sql.NVarChar(150), user)
      .query("UPDATE dbo.refunds SET reverted_at = @at, reverted_by = @user WHERE id = @id");
  });
}

/** Estorno avulso: um crédito numa fatura escolhida. */
export async function addCredit(
  purchaseId: number,
  year: number,
  month: number,
  amountCents: number,
  descriptionInput: string,
  userInput: string
) {
  const description = requireText(descriptionInput, "Informe a descrição do estorno.", 300);
  const user = requireUser(userInput);
  const pool = await getPool();
  await withTransaction(pool, async (tx) => {
    const r = await new sql.Request(tx).input("id", sql.Int, purchaseId).query(
      "SELECT total_cents FROM dbo.purchases WITH (UPDLOCK) WHERE id = @id"
    );
    const row = r.recordset[0];
    if (!row) throw new UserError("Compra não encontrada.");
    if (await hasActiveRefund(tx, purchaseId)) {
      throw new UserError("Esta compra já foi estornada por inteiro.");
    }
    const total = num(row.total_cents);
    const already = await activeCreditsTotal(tx, purchaseId);
    if (already + amountCents > total) {
      throw new UserError(`Os estornos desta compra somariam ${money(already + amountCents)}, ` +
        `mais que o valor da compra (${money(total)}).`);
    }
    await new sql.Request(tx)
      .input("pid", sql.Int, purchaseId)
      .input("y", sql.Int, year)
      .input("m", sql.Int, month)
      .input("amount", sql.BigInt, amountCents)
      .input("description", sql.NVarChar(300), description)
      .input("user", sql.NVarChar(150), user)
      .input("at", sql.VarChar(19), nowIso())
      .query(`
        INSERT INTO dbo.credits(purchase_id, invoice_year, invoice_month,
          amount_cents, description, created_by, created_at)
        VALUES (@pid, @y, @m, @amount, @description, @user, @at)
      `);
  });
}

export async function removeCredit(creditId: number, userInput: string) {
  const user = requireUser(userInput);
  const pool = await getPool();
  await withTransaction(pool, async (tx) => {
    const r = await new sql.Request(tx).input("id", sql.Int, creditId).query(
      "SELECT removed_at, refund_id FROM dbo.credits WITH (UPDLOCK) WHERE id = @id"
    );
    const row = r.recordset[0];
    if (!row) throw new UserError("Estorno não encontrado.");
    if (row.removed_at) throw new UserError("Este estorno já foi excluído.");
    if (row.refund_id) {
      throw new UserError("Este lançamento faz parte do estorno da compra. " +
        "Desfaça o estorno da compra inteiro.");
    }
    await new sql.Request(tx)
      .input("id", sql.Int, creditId)
      .input("at", sql.VarChar(19), nowIso())
      .input("user", sql.NVarChar(150), user)
      .query("UPDATE dbo.credits SET removed_at = @at, removed_by = @user WHERE id = @id");
  });
}

// ------------------------------------------------------------------ faturas
export async function getInvoice(year: number, month: number, cardId: number | null): Promise<InvoiceRow[]> {
  const pool = await getPool();
  const req = pool.request().input("y", sql.Int, year).input("m", sql.Int, month);
  let q = `
    SELECT i.id, c.name AS card, p.description, p.responsible,
           i.installment_number, p.installments_count,
           i.amount_cents, i.paid, p.purchase_date,
           ${REFUNDED_SQL} AS refunded
    FROM dbo.installments i
    JOIN dbo.purchases p ON p.id = i.purchase_id
    JOIN dbo.cards c ON c.id = p.card_id
    WHERE i.invoice_year = @y AND i.invoice_month = @m
      AND i.cancelled = 0`;
  if (cardId) {
    q += " AND c.id = @card_id";
    req.input("card_id", sql.Int, cardId);
  }
  q += " ORDER BY c.name, p.description, i.installment_number";
  const r = await req.query(q);
  return r.recordset.map((row) => ({ ...row, amount_cents: num(row.amount_cents) }));
}

export async function getInvoiceCredits(year: number, month: number, cardId: number | null): Promise<InvoiceCredit[]> {
  const pool = await getPool();
  const req = pool.request().input("y", sql.Int, year).input("m", sql.Int, month);
  let q = `
    SELECT cr.id, c.name AS card, cr.description, p.responsible,
           cr.amount_cents, p.purchase_date
    FROM dbo.credits cr
    JOIN dbo.purchases p ON p.id = cr.purchase_id
    JOIN dbo.cards c ON c.id = p.card_id
    WHERE cr.invoice_year = @y AND cr.invoice_month = @m
      AND cr.removed_at IS NULL`;
  if (cardId) {
    q += " AND c.id = @card_id";
    req.input("card_id", sql.Int, cardId);
  }
  q += " ORDER BY c.name, cr.description";
  const r = await req.query(q);
  return r.recordset.map((row) => ({ ...row, amount_cents: num(row.amount_cents) }));
}

export async function setPaid(installmentId: number, paid: boolean) {
  const pool = await getPool();
  // Parcelas de compra estornada já estão abatidas pelo estorno:
  // mudar o pagamento faria o crédito abater em dobro.
  const r = await pool.request().input("id", sql.Int, installmentId).query(`
    SELECT 1 AS x FROM dbo.installments i
    JOIN dbo.refunds r ON r.purchase_id = i.purchase_id
    WHERE i.id = @id AND r.reverted_at IS NULL
  `);
  if (r.recordset.length) {
    throw new UserError("Esta parcela pertence a uma compra estornada e não pode ter o " +
      "pagamento alterado. Para alterar, desfaça o estorno em Compras → Gerenciar.");
  }
  await pool
    .request()
    .input("id", sql.Int, installmentId)
    .input("paid", sql.Bit, paid)
    .query("UPDATE dbo.installments SET paid = @paid WHERE id = @id");
}
