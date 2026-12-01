// Tabelas de autenticação da versão web (o desktop em Python não usa).
// Compartilhado entre lib/db.ts e scripts/create-admin.mts.

export const AUTH_TABLES = [
  `IF OBJECT_ID(N'dbo.users', N'U') IS NULL
   BEGIN
     CREATE TABLE dbo.users (
       id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
       username NVARCHAR(100) NOT NULL CONSTRAINT UQ_users_username UNIQUE,
       name NVARCHAR(150) NOT NULL,
       password_hash VARCHAR(255) NOT NULL,
       is_admin BIT NOT NULL CONSTRAINT DF_users_is_admin DEFAULT (0),
       active BIT NOT NULL CONSTRAINT DF_users_active DEFAULT (1),
       created_at DATETIME2(0) NOT NULL CONSTRAINT DF_users_created_at DEFAULT (SYSUTCDATETIME()),
       last_login_at DATETIME2(0) NULL
     )
   END`,
  // Guarda só o hash SHA-256 do token do cookie, nunca o token.
  `IF OBJECT_ID(N'dbo.sessions', N'U') IS NULL
   BEGIN
     CREATE TABLE dbo.sessions (
       id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
       token_hash CHAR(64) NOT NULL CONSTRAINT UQ_sessions_token_hash UNIQUE,
       user_id INT NOT NULL,
       created_at DATETIME2(0) NOT NULL CONSTRAINT DF_sessions_created_at DEFAULT (SYSUTCDATETIME()),
       expires_at DATETIME2(0) NOT NULL,
       CONSTRAINT FK_sessions_users FOREIGN KEY (user_id)
         REFERENCES dbo.users(id) ON DELETE CASCADE
     )
   END`,
];

/** Normaliza o login: sem espaços nas pontas e em minúsculas. */
export function normalizeUsername(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

export const USERNAME_PATTERN = /^[a-z0-9._-]{3,100}$/;
