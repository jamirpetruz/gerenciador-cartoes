# Gerenciador de Cartões — versão web (Next.js)

Versão web do `gerenciador_cartoes_sqlserver.py`. Usa o mesmo banco SQL Server e
as mesmas tabelas (`dbo.cards`, `dbo.purchases`, `dbo.installments`), então os dois
podem ser usados lado a lado.

## Configuração

1. Instale o Node.js 20 ou superior.
2. Copie `.env.example` para `.env.local` e informe servidor, banco, usuário e senha.
   (Use `SERVIDOR\INSTANCIA` em `CARTOES_SQL_SERVER` para instância nomeada.)
3. Instale as dependências:

   ```powershell
   npm install
   ```

4. Crie o primeiro administrador (a senha é pedida no terminal, sem aparecer):

   ```powershell
   npm run criar-admin -- admin "Nome Completo"
   ```

   O mesmo comando recupera o acesso: se o usuário já existir, a senha é
   redefinida, ele volta a ser administrador ativo e as sessões dele são encerradas.

## Executar

Desenvolvimento:

```powershell
npm run dev
```

Produção:

```powershell
npm run build
npm start
```

Acesse http://localhost:3000. Para liberar para outras máquinas da rede:
`npm start -- -H 0.0.0.0`.

As tabelas são criadas (e migradas) automaticamente no primeiro acesso ao banco.

## Telas

| Tela              | O que faz                                                                   |
|-------------------|-----------------------------------------------------------------------------|
| Faturas           | Fatura por mês/ano/cartão com estornos (valor negativo), total e pendente, marcar parcela paga, exportar `.xlsx` |
| Nova compra       | Registra a compra e gera as parcelas                                         |
| Compras           | Lista compras com pagas, canceladas, estornos e situação (Ativa, Parcial, Cancelada, Estornada) |
| Gerenciar compra  | Cancela parcelas pendentes (selecionadas ou todas), desfaz cancelamentos, estorna a compra inteira, lança/exclui estorno avulso |
| Cartões           | Cadastra e lista cartões                                                     |
| Usuários          | Só administradores: cria usuários, renomeia, redefine senha, dá/tira perfil de administrador, desativa/reativa |
| Minha senha       | Troca da própria senha (pede a senha atual)                                  |
| Login             | `/login`; toda outra tela e toda rota da API exigem sessão                    |

Regras (as mesmas do `gerenciador_cartoes_sqlserver.py`):

- Parcelas pagas nunca são canceladas; continuam nas faturas em que foram pagas.
- Cancelamento e estorno pedem motivo e registram o **usuário logado** (o nome vem da
  sessão, no servidor).
- Estorno da compra inteira: cada parcela pendente recebe crédito na própria fatura;
  o valor das já pagas volta somado na fatura aberta. Pode ser desfeito.
- Parcelas de compra estornada não podem ser marcadas como pagas/pendentes.

## Autenticação

- Usuários ficam em `dbo.users` (senha com hash scrypt) e sessões em `dbo.sessions`
  (só o hash SHA-256 do token; o token fica num cookie `httpOnly`, `SameSite=Lax`,
  `Secure` quando o acesso é por HTTPS). A sessão dura `CARTOES_SESSION_HOURS` horas
  (padrão 12).
- `proxy.ts` faz a checagem rápida (sem cookie → login / 401). A validação real é em
  `lib/auth.ts`: o layout `app/(app)/layout.tsx` e cada rota da API (`handle()` em
  `lib/api.ts`) conferem a sessão no banco a cada acesso — desativar um usuário ou
  trocar a senha derruba as sessões na hora.
- 5 senhas erradas seguidas para o mesmo usuário/IP bloqueiam o login por 15 minutos.
- Sempre fica pelo menos um administrador ativo; ninguém remove o próprio acesso.
- Em produção, publique atrás de HTTPS para a senha não trafegar em texto puro.

## Estrutura

- `lib/db.ts` — conexão (pacote `mssql`), criação das tabelas e consultas
- `lib/auth.ts`, `lib/users.ts`, `lib/password.ts` — sessão, usuários e hash de senha
- `lib/format.ts`, `lib/rules.ts` — dinheiro, meses, datas e regras de estorno
- `proxy.ts` — redireciona para o login quem não tem sessão
- `app/api/*` — rotas da API usadas pelas telas
- `app/(app)/*` — telas protegidas; `app/login` — tela de login
- `scripts/create-admin.mts` — comando `npm run criar-admin`

> Autenticação integrada do Windows não é suportada pelo driver padrão; use
> usuário e senha do SQL Server.
