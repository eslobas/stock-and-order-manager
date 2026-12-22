// Integração com MySQL real. Usa bases de dados próprias, criadas e apagadas aqui.
process.env.DB_STOCK_NAME = 'teste_gestao_stock';
process.env.DB_COMPRAS_NAME = 'teste_gestao_compras';

const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pool, T } = require('../db');
const app = require('../app');

let server;
let base;

const apagar = async () => {
    await pool.query('DROP DATABASE IF EXISTS teste_gestao_stock');
    await pool.query('DROP DATABASE IF EXISTS teste_gestao_compras');
};

before(async () => {
    await apagar();
    const sql = fs.readFileSync(path.join(__dirname, '..', 'schema.sql'), 'utf8')
        .replace(/--.*$/gm, '')
        .replaceAll('gestao_stock', 'teste_gestao_stock')
        .replaceAll('gestao_compras', 'teste_gestao_compras');
    const conn = await pool.getConnection();
    for (const stmt of sql.split(';').filter((s) => s.trim())) await conn.query(stmt);
    conn.release();
    server = app.listen(0);
    base = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
    server?.close();
    await apagar();
    await pool.end();
});

beforeEach(async () => {
    for (const t of [T.itens, T.compras, T.fornecedores, T.produtos]) await pool.query(`DELETE FROM ${t}`);
});

async function api(method, url, body) {
    const res = await fetch(base + url, {
        method,
        headers: { 'content-type': 'application/json' },
        body: body && JSON.stringify(body)
    });
    return { status: res.status, body: await res.json() };
}

const compra = (quantidade, extra = {}) => ({
    data_compra: '2026-07-01',
    itens: [{ produto_nome: 'Luvas', quantidade, preco_unitario: 2.5 }],
    ...extra
});
const recebida = { estado: 'recebido', data_recebimento: '2026-07-03' };

const stock = async () => {
    const { body } = await api('GET', '/stock/produtos');
    return body.find((p) => p.nome === 'Luvas')?.quantidade;
};

test('compra pendente fica registada com total e não mexe no stock', async () => {
    const { status, body } = await api('POST', '/compras', compra(4));
    assert.equal(status, 200);
    const { body: lida } = await api('GET', `/compras/${body.id}`);
    assert.equal(lida.valor_total, '10.00');
    assert.equal(lida.data_compra, '2026-07-01');
    assert.equal(await stock(), undefined);
});

test('receber, editar e reverter uma compra acerta o stock', async () => {
    const { body: { id } } = await api('POST', '/compras', compra(4));
    await api('PUT', `/compras/${id}`, compra(4, recebida));
    assert.equal(await stock(), 4);
    await api('PUT', `/compras/${id}`, compra(6, recebida));
    assert.equal(await stock(), 6);
    await api('PUT', `/compras/${id}`, compra(6, { estado: 'cancelado' }));
    assert.equal(await stock(), 0);
});

test('editar uma compra recebida não repõe unidades já consumidas', async () => {
    const { body: { id } } = await api('POST', '/compras', compra(10, recebida));
    const { body: [produto] } = await api('GET', '/stock/produtos');
    await api('PATCH', `/stock/produtos/${produto.id}/quantidade`, { quantidade: 2 });
    await api('PUT', `/compras/${id}`, compra(10, { ...recebida, observacoes: 'só mudou a nota' }));
    assert.equal(await stock(), 2);
});

test('se a compra falha, o stock também não muda', async () => {
    const { status } = await api('POST', '/compras', compra(5, { ...recebida, fornecedor_id: 999999 }));
    assert.equal(status, 500);
    assert.equal(await stock(), undefined);
    assert.deepEqual((await api('GET', '/compras')).body, []);
});

test('compras simultâneas do mesmo produto não perdem unidades', async () => {
    await api('POST', '/stock/produtos', { nome: 'Luvas', quantidade: 0 });
    await Promise.all(Array.from({ length: 5 }, () => api('POST', '/compras', compra(1, recebida))));
    assert.equal(await stock(), 5);
});

test('sugestões indicam o fornecedor mais barato', async () => {
    const ids = {};
    for (const nome of ['Caro', 'Barato']) ids[nome] = (await api('POST', '/fornecedores', { nome })).body.id;
    for (const [nome, preco_unitario] of [['Caro', 9], ['Barato', 3]]) {
        await api('POST', '/compras', {
            data_compra: '2026-07-01', ...recebida, fornecedor_id: ids[nome],
            itens: [{ produto_nome: 'Luvas', quantidade: 1, preco_unitario }]
        });
    }
    const { body: [s] } = await api('GET', '/integracao/sugestoes-compra');
    assert.equal(s.stock_atual, 2);
    assert.equal(s.fornecedores[0].fornecedor_nome, 'Barato');
    assert.equal(Number(s.fornecedores[0].preco_unitario), 3);
    assert.equal(Number(s.preco_medio_geral), 6);
});

test('estatísticas por estado somam os totais', async () => {
    await api('POST', '/compras', compra(2));
    await api('POST', '/compras', compra(4));
    const { body } = await api('GET', '/compras/stats/estados');
    assert.deepEqual(body, [{ estado: 'pendente', total: 2, valor_total: '15.00' }]);
});

test('erros do cliente devolvem 400/404', async () => {
    assert.equal((await api('PUT', '/compras/999999', compra(1))).status, 404);
    assert.equal((await api('PUT', '/stock/produtos/999999', { nome: 'X', quantidade: 1 })).status, 404);
    assert.equal((await api('GET', '/compras/abc')).status, 400);
    assert.equal((await api('POST', '/stock/produtos', { nome: 'X', quantidade: -1 })).status, 400);
    assert.equal((await api('POST', '/stock/produtos', { nome: ' ', quantidade: 1 })).status, 400);
});
