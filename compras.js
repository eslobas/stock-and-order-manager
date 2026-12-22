// Regras de negócio das compras: validação e efeito no stock.
const { T, withTransaction } = require('./db');

const ESTADOS = ['pendente', 'encomendado', 'recebido', 'cancelado'];

class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function isDate(v) {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const d = new Date(`${v}T00:00:00Z`);
    return !isNaN(d) && d.toISOString().startsWith(v); // rejeita 2026-02-31
}

function validarCompra(body = {}) {
    const { fornecedor_id, data_compra, data_recebimento, estado = 'pendente', observacoes, itens } = body;
    const falha = (msg) => { throw new HttpError(400, msg); };

    if (!isDate(data_compra)) falha('Data da compra obrigatória (AAAA-MM-DD)');
    if (data_recebimento && !isDate(data_recebimento)) falha('Data de recebimento inválida (AAAA-MM-DD)');
    if (!ESTADOS.includes(estado)) falha(`Estado inválido. Use: ${ESTADOS.join(', ')}`);
    if (estado === 'recebido' && !data_recebimento) falha('Uma compra recebida precisa de data de recebimento');
    if (!Array.isArray(itens) || itens.length === 0) falha('Adicione pelo menos um item');

    return {
        fornecedor_id: fornecedor_id || null,
        data_compra,
        data_recebimento: data_recebimento || null,
        estado,
        observacoes: observacoes || null,
        itens: itens.map((item) => {
            const produto_nome = String(item?.produto_nome ?? '').trim();
            const quantidade = Number(item?.quantidade);
            const preco_unitario = Number(item?.preco_unitario);
            if (!produto_nome) falha('Nome do produto obrigatório');
            if (!Number.isInteger(quantidade) || quantidade <= 0) falha('Quantidade deve ser um inteiro > 0');
            if (!Number.isFinite(preco_unitario) || preco_unitario <= 0) falha('Preço deve ser > 0');
            return { produto_nome, quantidade, preco_unitario };
        })
    };
}

// Só as compras recebidas contam para o stock.
const itensEmStock = (estado, itens) => (estado === 'recebido' ? itens : []);

/**
 * Diferença líquida de stock por produto entre dois conjuntos de itens.
 * Aplicar só a diferença evita stock fantasma: remover tudo (com mínimo de 0) e
 * voltar a somar repunha unidades que já tinham sido consumidas.
 */
function diferencaStock(antes, depois) {
    const deltas = new Map();
    const somar = (itens, sinal) => itens.forEach(({ produto_nome, quantidade }) =>
        deltas.set(produto_nome, (deltas.get(produto_nome) || 0) + sinal * quantidade));
    somar(antes, -1);
    somar(depois, 1);
    return [...deltas].filter(([, delta]) => delta !== 0);
}

async function aplicarStock(conn, deltas) {
    for (const [nome, delta] of deltas) {
        const [[produto]] = await conn.query(
            `SELECT id FROM ${T.produtos} WHERE nome = ? ORDER BY id LIMIT 1 FOR UPDATE`, [nome]
        );
        if (produto) {
            await conn.query(
                `UPDATE ${T.produtos} SET quantidade = GREATEST(0, quantidade + ?) WHERE id = ?`,
                [delta, produto.id]
            );
        } else if (delta > 0) {
            await conn.query(`INSERT INTO ${T.produtos} (nome, quantidade) VALUES (?, ?)`, [nome, delta]);
        }
    }
}

/** Cria (sem id) ou atualiza (com id) uma compra e acerta o stock, tudo numa transação. */
async function guardarCompra(body, id = null) {
    const { itens, ...campos } = validarCompra(body);
    const total = itens.reduce((soma, i) => soma + i.quantidade * i.preco_unitario, 0);
    const linha = { ...campos, valor_total: total.toFixed(2) };

    return withTransaction(async (conn) => {
        let antes = [];
        if (id === null) {
            const [result] = await conn.query(`INSERT INTO ${T.compras} SET ?`, [linha]);
            id = result.insertId;
        } else {
            const [[anterior]] = await conn.query(
                `SELECT estado FROM ${T.compras} WHERE id = ? FOR UPDATE`, [id]
            );
            if (!anterior) throw new HttpError(404, 'Compra não encontrada');
            const [itensAntigos] = await conn.query(
                `SELECT produto_nome, quantidade FROM ${T.itens} WHERE compra_id = ?`, [id]
            );
            antes = itensEmStock(anterior.estado, itensAntigos);
            await conn.query(`UPDATE ${T.compras} SET ? WHERE id = ?`, [linha, id]);
            await conn.query(`DELETE FROM ${T.itens} WHERE compra_id = ?`, [id]);
        }

        await conn.query(
            `INSERT INTO ${T.itens} (compra_id, produto_nome, quantidade, preco_unitario) VALUES ?`,
            [itens.map((i) => [id, i.produto_nome, i.quantidade, i.preco_unitario])]
        );
        await aplicarStock(conn, diferencaStock(antes, itensEmStock(campos.estado, itens)));
        return id;
    });
}

module.exports = { HttpError, validarCompra, diferencaStock, guardarCompra };
