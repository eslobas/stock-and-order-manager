-- Integrated Stock + Purchasing system — MySQL schema (two databases)
-- Run:  mysql -u root -p < schema.sql

-- ============ STOCK ============
CREATE DATABASE IF NOT EXISTS gestao_stock
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE gestao_stock;

CREATE TABLE IF NOT EXISTS produtos (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  nome       VARCHAR(255) NOT NULL,
  quantidade INT NOT NULL DEFAULT 0,
  INDEX idx_prod_nome (nome)
);

-- ============ PURCHASING ============
CREATE DATABASE IF NOT EXISTS gestao_compras
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE gestao_compras;

CREATE TABLE IF NOT EXISTS fornecedores (
  id       INT AUTO_INCREMENT PRIMARY KEY,
  nome     VARCHAR(255) NOT NULL,
  contacto VARCHAR(100) DEFAULT NULL,
  email    VARCHAR(255) DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS compras (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  fornecedor_id    INT DEFAULT NULL,
  data_compra      DATE DEFAULT NULL,
  data_recebimento DATE DEFAULT NULL,
  estado           VARCHAR(50) NOT NULL DEFAULT 'pendente',
  observacoes      TEXT DEFAULT NULL,
  valor_total      DECIMAL(12,2) NOT NULL DEFAULT 0,
  FOREIGN KEY (fornecedor_id) REFERENCES fornecedores(id) ON DELETE SET NULL,
  INDEX idx_compra_estado (estado)
);

CREATE TABLE IF NOT EXISTS compra_itens (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  compra_id      INT NOT NULL,
  produto_nome   VARCHAR(255) NOT NULL,
  quantidade     INT NOT NULL DEFAULT 1,
  preco_unitario DECIMAL(12,2) NOT NULL DEFAULT 0,
  FOREIGN KEY (compra_id) REFERENCES compras(id) ON DELETE CASCADE,
  INDEX idx_item_compra (compra_id)
);

-- Bases de dados criadas antes de valor_total existir no schema:
--   ALTER TABLE gestao_compras.compras ADD COLUMN valor_total DECIMAL(12,2) NOT NULL DEFAULT 0
