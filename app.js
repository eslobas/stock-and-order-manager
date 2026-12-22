const express = require('express');
const path = require('path');
const { pool, T, withTransaction } = require('./db');
const { HttpError, guardarCompra } = require('./compras');

const STOCK_MINIMO = 3;

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Encaminha os erros das rotas assíncronas para o tratamento central no fim do ficheiro
const rota = (fn) => (req, res, next) => fn(req, res).catch(next);

app.param('id', (req, res, next, id) =>
    /^\d+$/.test(id) ? next() : next(new HttpError(400, 'ID inválido')));

function obrigatorio(valor, mensagem) {
    const texto = String(valor ?? '').trim();
    if (!texto) throw new HttpError(400, mensagem);
    return texto;
}

function validarQuantidade(valor) {
    const quantidade = valor === '' || valor === null ? NaN : Number(valor);
    if (!Number.isInteger(quantidade) || quantidade < 0) {
        throw new HttpError(400, 'Quantidade deve ser um inteiro >= 0');
    }
    return quantidade;
}

function exigirLinha(result, mensagem) {
    if (result.affectedRows === 0) throw new HttpError(404, mensagem);
}

// ========== STOCK ==========
app.get('/api/stock/produtos', rota(async (req, res) => {
    const [rows] = await pool.query(`SELECT * FROM ${T.produtos} ORDER BY nome`);
    res.json(rows);
}));

app.get('/api/stock/produtos/baixo-stock', rota(async (req, res) => {
    const [rows] = await pool.query(
        `SELECT * FROM ${T.produtos} WHERE quantidade <= ? ORDER BY quantidade`, [STOCK_MINIMO]
    );
    res.json(rows);
}));

app.get('/api/stock/produtos/busca/:termo', rota(async (req, res) => {
    const [rows] = await pool.query(
        `SELECT * FROM ${T.produtos} WHERE nome LIKE ? ORDER BY nome`, [`%${req.params.termo}%`]
    );
    res.json(rows);
}));

app.post('/api/stock/produtos', rota(async (req, res) => {
    const nome = obrigatorio(req.body.nome, 'Nome obrigatório');
    const quantidade = validarQuantidade(req.body.quantidade);
    const [result] = await pool.query(
        `INSERT INTO ${T.produtos} (nome, quantidade) VALUES (?, ?)`, [nome, quantidade]
    );
    res.json({ id: result.insertId, nome, quantidade });
}));

app.put('/api/stock/produtos/:id', rota(async (req, res) => {
    const nome = obrigatorio(req.body.nome, 'Nome obrigatório');
    const quantidade = validarQuantidade(req.body.quantidade);
    const [result] = await pool.query(
        `UPDATE ${T.produtos} SET nome = ?, quantidade = ? WHERE id = ?`, [nome, quantidade, req.params.id]
    );
    exigirLinha(result, 'Produto não encontrado');
    res.json({ success: true });
}));

app.patch('/api/stock/produtos/:id/quantidade', rota(async (req, res) => {
    const [result] = await pool.query(
        `UPDATE ${T.produtos} SET quantidade = ? WHERE id = ?`,
        [validarQuantidade(req.body.quantidade), req.params.id]
    );
    exigirLinha(result, 'Produto não encontrado');
    res.json({ success: true });
}));

app.delete('/api/stock/produtos/:id', rota(async (req, res) => {
    await pool.query(`DELETE FROM ${T.produtos} WHERE id = ?`, [req.params.id]);
    res.json({ success: true });
}));

// ========== FORNECEDORES ==========
app.get('/api/fornecedores', rota(async (req, res) => {
    const [rows] = await pool.query(`SELECT * FROM ${T.fornecedores} ORDER BY nome`);
    res.json(rows);
}));

app.get('/api/fornecedores/stats', rota(async (req, res) => {
    const produto = String(req.query.produto ?? '').trim();
    const [rows] = await pool.query(`
        SELECT f.id, f.nome,
               AVG(ci.preco_unitario) AS preco_medio,
               AVG(DATEDIFF(c.data_recebimento, c.data_compra)) AS tempo_medio_dias,
               COUNT(DISTINCT c.id) AS total_compras
        FROM ${T.fornecedores} f
        LEFT JOIN ${T.compras} c ON f.id = c.fornecedor_id
        LEFT JOIN ${T.itens} ci ON c.id = ci.compra_id
        ${produto ? 'WHERE ci.produto_nome LIKE ?' : ''}
        GROUP BY f.id, f.nome`, produto ? [`%${produto}%`] : []);
    res.json(rows);
}));

app.post('/api/fornecedores', rota(async (req, res) => {
    const nome = obrigatorio(req.body.nome, 'Nome obrigatório');
    const { contacto = null, email = null } = req.body;
    const [result] = await pool.query(
        `INSERT INTO ${T.fornecedores} (nome, contacto, email) VALUES (?, ?, ?)`,
        [nome, contacto || null, email || null]
    );
    res.json({ id: result.insertId, nome, contacto, email });
}));

app.put('/api/fornecedores/:id', rota(async (req, res) => {
    const nome = obrigatorio(req.body.nome, 'Nome obrigatório');
    const { contacto, email } = req.body;
    const [result] = await pool.query(
        `UPDATE ${T.fornecedores} SET nome = ?, contacto = ?, email = ? WHERE id = ?`,
        [nome, contacto || null, email || null, req.params.id]
    );
    exigirLinha(result, 'Fornecedor não encontrado');
    res.json({ success: true });
}));

app.delete('/api/fornecedores/:id', rota(async (req, res) => {
    // As compras ficam: não dependemos do ON DELETE SET NULL em bases de dados antigas
    await withTransaction(async (conn) => {
        await conn.query(`UPDATE ${T.compras} SET fornecedor_id = NULL WHERE fornecedor_id = ?`, [req.params.id]);
        await conn.query(`DELETE FROM ${T.fornecedores} WHERE id = ?`, [req.params.id]);
    });
    res.json({ success: true });
}));

// ========== COMPRAS ==========
const SELECT_COMPRA = `
    SELECT c.*, f.nome AS fornecedor_nome
    FROM ${T.compras} c
    LEFT JOIN ${T.fornecedores} f ON c.fornecedor_id = f.id`;

app.get('/api/compras', rota(async (req, res) => {
    const { estado } = req.query;
    const search = String(req.query.search ?? '').trim();
    const where = [];
    const params = [];
    if (estado) {
        where.push('c.estado = ?');
        params.push(String(estado));
    }
    if (search) {
        where.push(`(f.nome LIKE ? OR EXISTS (
            SELECT 1 FROM ${T.itens} ci WHERE ci.compra_id = c.id AND ci.produto_nome LIKE ?))`);
        params.push(`%${search}%`, `%${search}%`);
    }
    const [rows] = await pool.query(
        `${SELECT_COMPRA} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
         ORDER BY c.data_compra DESC, c.id DESC`, params
    );
    res.json(rows);
}));

app.get('/api/compras/stats/estados', rota(async (req, res) => {
    const [rows] = await pool.query(
        `SELECT estado, COUNT(*) AS total, SUM(valor_total) AS valor_total FROM ${T.compras} GROUP BY estado`
    );
    res.json(rows);
}));

app.get('/api/compras/:id', rota(async (req, res) => {
    const [[compra]] = await pool.query(`${SELECT_COMPRA} WHERE c.id = ?`, [req.params.id]);
    if (!compra) throw new HttpError(404, 'Compra não encontrada');
    const [itens] = await pool.query(`SELECT * FROM ${T.itens} WHERE compra_id = ?`, [req.params.id]);
    res.json({ ...compra, itens });
}));

app.post('/api/compras', rota(async (req, res) => {
    const id = await guardarCompra(req.body);
    res.json({
        id,
        success: true,
        stockAtualizado: req.body.estado === 'recebido'
            ? 'Stock atualizado com sucesso'
            : 'Compra registada (pendente)'
    });
}));

app.put('/api/compras/:id', rota(async (req, res) => {
    await guardarCompra(req.body, Number(req.params.id));
    res.json({ success: true });
}));

// Apagar uma compra só remove o registo; o stock não é alterado.
app.delete('/api/compras/:id', rota(async (req, res) => {
    await pool.query(`DELETE FROM ${T.compras} WHERE id = ?`, [req.params.id]);
    res.json({ success: true });
}));

// ========== INTEGRAÇÃO: sugestões de compra para produtos com pouco stock ==========
app.get('/api/integracao/sugestoes-compra', rota(async (req, res) => {
    const [produtos] = await pool.query(
        `SELECT nome, quantidade FROM ${T.produtos} WHERE quantidade <= ? ORDER BY quantidade`, [STOCK_MINIMO]
    );

    const sugestoes = await Promise.all(produtos.map(async ({ nome, quantidade }) => {
        const termo = `%${nome}%`;
        const [[melhores], [[media]]] = await Promise.all([
            pool.query(`
                SELECT f.id AS fornecedor_id, f.nome AS fornecedor_nome,
                       MIN(ci.preco_unitario) AS preco_unitario, COUNT(*) AS total_compras
                FROM ${T.itens} ci
                JOIN ${T.compras} c ON ci.compra_id = c.id
                JOIN ${T.fornecedores} f ON c.fornecedor_id = f.id
                WHERE ci.produto_nome LIKE ? AND c.estado = 'recebido'
                GROUP BY f.id, f.nome
                ORDER BY preco_unitario
                LIMIT 3`, [termo]),
            pool.query(`
                SELECT AVG(ci.preco_unitario) AS preco_medio
                FROM ${T.itens} ci
                JOIN ${T.compras} c ON ci.compra_id = c.id
                WHERE ci.produto_nome LIKE ? AND c.estado = 'recebido'`, [termo])
        ]);
        return {
            produto: nome,
            stock_atual: quantidade,
            stock_minimo: STOCK_MINIMO,
            sugestao_compra: true,
            fornecedores: melhores.map((f) => ({ ...f, preco_medio: media.preco_medio })),
            preco_medio_geral: media.preco_medio,
            mensagem: melhores.length
                ? 'Encontrados fornecedores para este produto'
                : 'Será melhor comprar mais'
        };
    }));
    res.json(sugestoes);
}));

// ========== PÁGINAS ==========
app.get('/stock', (req, res) => res.sendFile(path.join(__dirname, 'public', 'stock.html')));
app.get('/compras', (req, res) => res.sendFile(path.join(__dirname, 'public', 'compras.html')));

// ========== ERROS ==========
app.use('/api', (req, res) => res.status(404).json({ error: 'Rota não encontrada' }));

app.use((err, req, res, next) => {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Erro interno do servidor' : err.message });
});

module.exports = app;
