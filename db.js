require('dotenv').config();
const mysql = require('mysql2/promise');

const STOCK_DB = process.env.DB_STOCK_NAME || 'gestao_stock';
const COMPRAS_DB = process.env.DB_COMPRAS_NAME || 'gestao_compras';

// Uma só ligação serve as duas bases de dados (mesmo servidor MySQL), por isso
// uma compra e o respetivo movimento de stock cabem na mesma transação.
const pool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    waitForConnections: true,
    connectionLimit: 10,
    // DATE como 'YYYY-MM-DD': convertido para Date, o dia recuava um no horário de verão
    dateStrings: true
});

const tabela = (db, nome) => `${mysql.escapeId(db)}.${mysql.escapeId(nome)}`;

const T = {
    produtos: tabela(STOCK_DB, 'produtos'),
    fornecedores: tabela(COMPRAS_DB, 'fornecedores'),
    compras: tabela(COMPRAS_DB, 'compras'),
    itens: tabela(COMPRAS_DB, 'compra_itens')
};

async function withTransaction(fn) {
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const result = await fn(conn);
        await conn.commit();
        return result;
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }
}

module.exports = { pool, T, withTransaction };
