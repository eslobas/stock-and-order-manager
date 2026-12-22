// Regras puras: não precisam de MySQL.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validarCompra, diferencaStock } = require('../compras');
const { pool } = require('../db');

test.after(() => pool.end());

const item = (produto_nome, quantidade, preco_unitario = 1) => ({ produto_nome, quantidade, preco_unitario });
const compra = (extra = {}) => ({ data_compra: '2026-07-01', itens: [item('Luvas', 2)], ...extra });

test('diferencaStock devolve só o que mudou', () => {
    assert.deepEqual(diferencaStock([], [item('A', 5)]), [['A', 5]]);
    assert.deepEqual(diferencaStock([item('A', 5)], []), [['A', -5]]);
    assert.deepEqual(diferencaStock([item('A', 5), item('B', 1)], [item('A', 5), item('B', 3)]), [['B', 2]]);
});

test('diferencaStock junta linhas repetidas do mesmo produto', () => {
    assert.deepEqual(diferencaStock([], [item('A', 2), item('A', 3)]), [['A', 5]]);
});

test('validarCompra converte números recebidos como texto', () => {
    const { itens } = validarCompra(compra({ itens: [item(' Luvas ', '3', '2.5')] }));
    assert.deepEqual(itens, [{ produto_nome: 'Luvas', quantidade: 3, preco_unitario: 2.5 }]);
});

for (const [nome, body] of Object.entries({
    'sem data': compra({ data_compra: undefined }),
    'data impossível': compra({ data_compra: '2026-02-31' }),
    'estado desconhecido': compra({ estado: 'perdido' }),
    'recebida sem data de recebimento': compra({ estado: 'recebido' }),
    'sem itens': compra({ itens: [] }),
    'quantidade negativa': compra({ itens: [item('A', -1)] }),
    'quantidade decimal': compra({ itens: [item('A', 1.5)] }),
    'preço não numérico': compra({ itens: [item('A', 1, 'abc')] })
})) {
    test(`validarCompra rejeita compra ${nome}`, () => {
        assert.throws(() => validarCompra(body), { status: 400 });
    });
}
