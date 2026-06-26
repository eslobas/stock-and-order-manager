require('dotenv').config();
const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
const path = require('path');

const app = express();

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// ========== CONFIGURAÇÃO DAS BASES DE DADOS ==========
// Credenciais via variáveis de ambiente (ver .env.example).
const baseDbConfig = {
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
};

const dbConfigStock = { ...baseDbConfig, database: process.env.DB_STOCK_NAME || 'gestao_stock' };
const dbConfigCompras = { ...baseDbConfig, database: process.env.DB_COMPRAS_NAME || 'gestao_compras' };

const poolStock = mysql.createPool(dbConfigStock);
const poolCompras = mysql.createPool(dbConfigCompras);

// Testar conexões
(async () => {
    try {
        const connStock = await poolStock.getConnection();
        console.log('✅ MySQL Stock conectado');
        connStock.release();
        
        const connCompras = await poolCompras.getConnection();
        console.log('✅ MySQL Compras conectado');
        connCompras.release();
    } catch (err) {
        console.error('❌ Erro MySQL:', err.message);
    }
})();

// ========== ENDPOINTS DO SISTEMA DE STOCK ==========
app.get('/api/stock/produtos', async (req, res) => {
    try {
        const [rows] = await poolStock.query('SELECT * FROM produtos ORDER BY nome');
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/stock/produtos/busca/:termo', async (req, res) => {
    try {
        const termo = `%${req.params.termo}%`;
        const [rows] = await poolStock.query(
            'SELECT * FROM produtos WHERE nome LIKE ? ORDER BY nome',
            [termo]
        );
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/stock/produtos', async (req, res) => {
    try {
        const { nome, quantidade } = req.body;
        const [result] = await poolStock.query(
            'INSERT INTO produtos (nome, quantidade) VALUES (?, ?)',
            [nome, quantidade]
        );
        res.json({ id: result.insertId, nome, quantidade });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/stock/produtos/:id', async (req, res) => {
    try {
        const { nome, quantidade } = req.body;
        await poolStock.query(
            'UPDATE produtos SET nome = ?, quantidade = ? WHERE id = ?',
            [nome, quantidade, req.params.id]
        );
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.patch('/api/stock/produtos/:id/quantidade', async (req, res) => {
    try {
        const { quantidade } = req.body;
        await poolStock.query(
            'UPDATE produtos SET quantidade = ? WHERE id = ?',
            [quantidade, req.params.id]
        );
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/stock/produtos/:id', async (req, res) => {
    try {
        await poolStock.query('DELETE FROM produtos WHERE id = ?', [req.params.id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ========== NOVO ENDPOINT: Produtos com stock baixo/zero ==========
app.get('/api/stock/produtos/baixo-stock', async (req, res) => {
    try {
        const [rows] = await poolStock.query(
            'SELECT * FROM produtos WHERE quantidade <= 3 ORDER BY quantidade ASC'
        );
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ========== ENDPOINTS DO SISTEMA DE COMPRAS (COPIADOS DO TEU CÓDIGO) ==========
app.get('/api/fornecedores', async (req, res) => {
    try {
        const [rows] = await poolCompras.query('SELECT * FROM fornecedores ORDER BY nome');
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/fornecedores', async (req, res) => {
    try {
        const { nome, contacto, email } = req.body;
        if (!nome) return res.status(400).json({ error: 'Nome obrigatório' });
        const [result] = await poolCompras.query(
            'INSERT INTO fornecedores (nome, contacto, email) VALUES (?, ?, ?)',
            [nome, contacto || null, email || null]
        );
        res.json({ id: result.insertId, nome, contacto, email });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/fornecedores/:id', async (req, res) => {
    try {
        const { nome, contacto, email } = req.body;
        if (!nome) return res.status(400).json({ error: 'Nome obrigatório' });
        await poolCompras.query(
            'UPDATE fornecedores SET nome = ?, contacto = ?, email = ? WHERE id = ?',
            [nome, contacto || null, email || null, req.params.id]
        );
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/fornecedores/:id', async (req, res) => {
    const conn = await poolCompras.getConnection();
    try {
        await conn.beginTransaction();
        await conn.query('UPDATE compras SET fornecedor_id = NULL WHERE fornecedor_id = ?', [req.params.id]);
        await conn.query('DELETE FROM fornecedores WHERE id = ?', [req.params.id]);
        await conn.commit();
        res.json({ success: true });
    } catch (err) {
        await conn.rollback();
        res.status(500).json({ error: err.message });
    } finally {
        conn.release();
    }
});

app.get('/api/fornecedores/stats', async (req, res) => {
    try {
        const { produto } = req.query;
        let query = `
            SELECT 
                f.id,
                f.nome,
                AVG(ci.preco_unitario) as preco_medio,
                AVG(DATEDIFF(c.data_recebimento, c.data_compra)) as tempo_medio_dias,
                COUNT(DISTINCT c.id) as total_compras
            FROM fornecedores f
            LEFT JOIN compras c ON f.id = c.fornecedor_id
            LEFT JOIN compra_itens ci ON c.id = ci.compra_id
        `;
        const params = [];
        if (produto && produto.trim() !== '') {
            query += ' WHERE ci.produto_nome LIKE ?';
            params.push(`%${produto}%`);
        }
        query += ' GROUP BY f.id, f.nome';
        const [rows] = await poolCompras.query(query, params);
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/compras', async (req, res) => {
    try {
        const { estado, search } = req.query;
        let query = `
            SELECT c.*, f.nome as fornecedor_nome 
            FROM compras c
            LEFT JOIN fornecedores f ON c.fornecedor_id = f.id
        `;
        const params = [];
        const where = [];

        if (estado) {
            where.push('c.estado = ?');
            params.push(estado);
        }

        if (search && search.trim() !== '') {
            const termo = `%${search}%`;
            where.push(`(
                f.nome LIKE ? OR 
                EXISTS (SELECT 1 FROM compra_itens ci WHERE ci.compra_id = c.id AND ci.produto_nome LIKE ?)
            )`);
            params.push(termo, termo);
        }

        if (where.length) {
            query += ' WHERE ' + where.join(' AND ');
        }

        query += ' ORDER BY c.data_compra DESC, c.id DESC';
        const [rows] = await poolCompras.query(query, params);
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/compras/:id', async (req, res) => {
    try {
        const [compra] = await poolCompras.query(`
            SELECT c.*, f.nome as fornecedor_nome 
            FROM compras c
            LEFT JOIN fornecedores f ON c.fornecedor_id = f.id
            WHERE c.id = ?
        `, [req.params.id]);
        if (compra.length === 0) return res.status(404).json({ error: 'Compra não encontrada' });

        const [itens] = await poolCompras.query(
            'SELECT * FROM compra_itens WHERE compra_id = ?',
            [req.params.id]
        );
        res.json({ ...compra[0], itens });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ========== ENDPOINT MODIFICADO: Criar compra com atualização automática do stock ==========
app.post('/api/compras', async (req, res) => {
    const connCompras = await poolCompras.getConnection();
    const connStock = await poolStock.getConnection();
    
    try {
        await connCompras.beginTransaction();
        await connStock.beginTransaction();

        const { fornecedor_id, data_compra, data_recebimento, estado, observacoes, itens } = req.body;
        if (!data_compra) throw new Error('Data da compra obrigatória');
        if (!itens || itens.length === 0) throw new Error('Adicione pelo menos um item');

        for (const item of itens) {
            if (!item.produto_nome) throw new Error('Nome do produto obrigatório');
            if (item.quantidade <= 0) throw new Error('Quantidade deve ser > 0');
            if (item.preco_unitario <= 0) throw new Error('Preço deve ser > 0');
        }

        // Inserir compra
        const [compraResult] = await connCompras.query(
            'INSERT INTO compras (fornecedor_id, data_compra, data_recebimento, estado, observacoes) VALUES (?, ?, ?, ?, ?)',
            [fornecedor_id || null, data_compra, data_recebimento || null, estado || 'pendente', observacoes || null]
        );
        const compraId = compraResult.insertId;

        let total = 0;
        for (const item of itens) {
            const subtotal = item.quantidade * item.preco_unitario;
            total += subtotal;
            await connCompras.query(
                'INSERT INTO compra_itens (compra_id, produto_nome, quantidade, preco_unitario) VALUES (?, ?, ?, ?)',
                [compraId, item.produto_nome, item.quantidade, item.preco_unitario]
            );
            
            // SE A COMPRA JÁ FOI RECEBIDA, ATUALIZAR O STOCK AUTOMATICAMENTE
            if (estado === 'recebido' && data_recebimento) {
                // Verificar se o produto já existe no stock
                const [produtoExistente] = await connStock.query(
                    'SELECT id, quantidade FROM produtos WHERE nome = ?',
                    [item.produto_nome]
                );
                
                if (produtoExistente.length > 0) {
                    // Atualizar quantidade existente
                    const novaQuantidade = produtoExistente[0].quantidade + item.quantidade;
                    await connStock.query(
                        'UPDATE produtos SET quantidade = ? WHERE id = ?',
                        [novaQuantidade, produtoExistente[0].id]
                    );
                    console.log(`📦 Stock atualizado: ${item.produto_nome} +${item.quantidade} (total: ${novaQuantidade})`);
                } else {
                    // Criar novo produto no stock
                    await connStock.query(
                        'INSERT INTO produtos (nome, quantidade) VALUES (?, ?)',
                        [item.produto_nome, item.quantidade]
                    );
                    console.log(`📦 Novo produto criado no stock: ${item.produto_nome} (${item.quantidade})`);
                }
            }
        }

        await connCompras.query('UPDATE compras SET valor_total = ? WHERE id = ?', [total, compraId]);

        await connCompras.commit();
        await connStock.commit();
        
        res.json({ 
            id: compraId, 
            success: true, 
            stockAtualizado: estado === 'recebido' ? 'Stock atualizado com sucesso' : 'Compra registada (pendente)'
        });
    } catch (err) {
        await connCompras.rollback();
        await connStock.rollback();
        res.status(400).json({ error: err.message });
    } finally {
        connCompras.release();
        connStock.release();
    }
});

// ========== ENDPOINT MODIFICADO: Atualizar compra ==========
app.put('/api/compras/:id', async (req, res) => {
    const connCompras = await poolCompras.getConnection();
    const connStock = await poolStock.getConnection();
    
    try {
        await connCompras.beginTransaction();
        await connStock.beginTransaction();

        const { fornecedor_id, data_compra, data_recebimento, estado, observacoes, itens } = req.body;
        const compraId = req.params.id;

        if (!data_compra) throw new Error('Data da compra obrigatória');
        if (!itens || itens.length === 0) throw new Error('Adicione pelo menos um item');

        for (const item of itens) {
            if (!item.produto_nome) throw new Error('Nome do produto obrigatório');
            if (item.quantidade <= 0) throw new Error('Quantidade deve ser > 0');
            if (item.preco_unitario <= 0) throw new Error('Preço deve ser > 0');
        }

        // Buscar estado anterior da compra
        const [compraAnterior] = await connCompras.query(
            'SELECT estado, data_recebimento FROM compras WHERE id = ?',
            [compraId]
        );
        const estadoAnterior = compraAnterior[0]?.estado;
        const jaFoiRecebida = estadoAnterior === 'recebido';

        // Atualizar compra
        await connCompras.query(
            'UPDATE compras SET fornecedor_id = ?, data_compra = ?, data_recebimento = ?, estado = ?, observacoes = ? WHERE id = ?',
            [fornecedor_id || null, data_compra, data_recebimento || null, estado || 'pendente', observacoes || null, compraId]
        );

        // Buscar itens antigos para comparar
        const [itensAntigos] = await connCompras.query(
            'SELECT * FROM compra_itens WHERE compra_id = ?',
            [compraId]
        );

        await connCompras.query('DELETE FROM compra_itens WHERE compra_id = ?', [compraId]);

        let total = 0;
        for (const item of itens) {
            const subtotal = item.quantidade * item.preco_unitario;
            total += subtotal;
            await connCompras.query(
                'INSERT INTO compra_itens (compra_id, produto_nome, quantidade, preco_unitario) VALUES (?, ?, ?, ?)',
                [compraId, item.produto_nome, item.quantidade, item.preco_unitario]
            );
        }

        await connCompras.query('UPDATE compras SET valor_total = ? WHERE id = ?', [total, compraId]);

        // LÓGICA DE ATUALIZAÇÃO DO STOCK
        // Se a compra passou a ser recebida agora (não era recebida antes)
        if (estado === 'recebido' && data_recebimento && estadoAnterior !== 'recebido') {
            // Adicionar todos os itens ao stock
            for (const item of itens) {
                await atualizarStockProduto(connStock, item.produto_nome, item.quantidade, 'adicionar');
            }
            console.log(`📦 Compra #${compraId} marcada como recebida - stock atualizado`);
        }
        // Se a compra deixou de ser recebida (era recebida e agora não é)
        else if (estadoAnterior === 'recebido' && estado !== 'recebido') {
            // Remover os itens do stock (usando os itens antigos para saber o que remover)
            for (const item of itensAntigos) {
                await atualizarStockProduto(connStock, item.produto_nome, -item.quantidade, 'remover');
            }
            console.log(`📦 Compra #${compraId} deixou de ser recebida - stock ajustado`);
        }
        // Se continua recebida mas os itens mudaram (situação complexa - simplificamos)
        else if (estado === 'recebido' && estadoAnterior === 'recebido') {
            // Remover itens antigos e adicionar novos
            for (const item of itensAntigos) {
                await atualizarStockProduto(connStock, item.produto_nome, -item.quantidade, 'remover');
            }
            for (const item of itens) {
                await atualizarStockProduto(connStock, item.produto_nome, item.quantidade, 'adicionar');
            }
            console.log(`📦 Compra #${compraId} atualizada - stock reajustado`);
        }

        await connCompras.commit();
        await connStock.commit();
        
        res.json({ success: true });
    } catch (err) {
        await connCompras.rollback();
        await connStock.rollback();
        res.status(400).json({ error: err.message });
    } finally {
        connCompras.release();
        connStock.release();
    }
});

// Função auxiliar para atualizar stock
async function atualizarStockProduto(conn, nomeProduto, quantidade, operacao) {
    const [produtoExistente] = await conn.query(
        'SELECT id, quantidade FROM produtos WHERE nome = ?',
        [nomeProduto]
    );
    
    if (produtoExistente.length > 0) {
        const novaQuantidade = produtoExistente[0].quantidade + quantidade;
        // Garantir que não fica negativo
        const quantidadeFinal = Math.max(0, novaQuantidade);
        await conn.query(
            'UPDATE produtos SET quantidade = ? WHERE id = ?',
            [quantidadeFinal, produtoExistente[0].id]
        );
    } else if (quantidade > 0) {
        // Só criar se for para adicionar
        await conn.query(
            'INSERT INTO produtos (nome, quantidade) VALUES (?, ?)',
            [nomeProduto, quantidade]
        );
    }
}

// Resto dos endpoints de compras (DELETE, stats, etc.) iguais ao teu código
app.delete('/api/compras/:id', async (req, res) => {
    try {
        await poolCompras.query('DELETE FROM compras WHERE id = ?', [req.params.id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/compras/stats/estados', async (req, res) => {
    try {
        const [rows] = await poolCompras.query(`
            SELECT estado, COUNT(*) as total, SUM(valor_total) as valor_total
            FROM compras
            GROUP BY estado
        `);
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ========== ENDPOINT CORRIGIDO: Sugestões de compra baseadas em stock baixo ==========
app.get('/api/integracao/sugestoes-compra', async (req, res) => {
    try {
        // Buscar produtos com stock baixo (≤ 3) da base de stock
        const [produtosBaixoStock] = await poolStock.query(
            'SELECT * FROM produtos WHERE quantidade <= 3 ORDER BY quantidade ASC'
        );
        
        console.log(`📦 Produtos com stock baixo encontrados: ${produtosBaixoStock.length}`);
        
        // Para cada produto, buscar os melhores preços nos fornecedores
        const sugestoes = [];
        
        for (const produto of produtosBaixoStock) {
            try {
                // QUERY CORRIGIDA - sem o erro do GROUP BY
                const [melhoresPrecos] = await poolCompras.query(`
                    SELECT 
                        ci.produto_nome,
                        MIN(ci.preco_unitario) as melhor_preco,
                        f.id as fornecedor_id,
                        f.nome as fornecedor_nome,
                        COUNT(*) as total_compras
                    FROM compra_itens ci
                    JOIN compras c ON ci.compra_id = c.id
                    JOIN fornecedores f ON c.fornecedor_id = f.id
                    WHERE LOWER(ci.produto_nome) LIKE LOWER(?)
                    AND c.estado = 'recebido'
                    GROUP BY f.id, f.nome, ci.produto_nome
                    ORDER BY melhor_preco ASC
                    LIMIT 3
                `, [`%${produto.nome}%`]);
                
                // Buscar também o preço médio (opcional, com subquery)
                const [precoMedio] = await poolCompras.query(`
                    SELECT AVG(ci.preco_unitario) as preco_medio
                    FROM compra_itens ci
                    JOIN compras c ON ci.compra_id = c.id
                    WHERE LOWER(ci.produto_nome) LIKE LOWER(?)
                    AND c.estado = 'recebido'
                `, [`%${produto.nome}%`]);
                
                sugestoes.push({
                    produto: produto.nome,
                    stock_atual: produto.quantidade,
                    stock_minimo: 3,
                    sugestao_compra: true,
                    fornecedores: melhoresPrecos.map(f => ({
                        fornecedor_id: f.fornecedor_id,
                        fornecedor_nome: f.fornecedor_nome,
                        preco_unitario: f.melhor_preco,
                        preco_medio: precoMedio[0]?.preco_medio || null,
                        total_compras: f.total_compras
                    })),
                    preco_medio_geral: precoMedio[0]?.preco_medio || null,
                    mensagem: melhoresPrecos.length > 0 ? 
                        'Encontrados fornecedores para este produto' : 
                        'Será melhor comprar mais'
                });
            } catch (err) {
                console.log(`Erro ao buscar fornecedores para ${produto.nome}:`, err.message);
                sugestoes.push({
                    produto: produto.nome,
                    stock_atual: produto.quantidade,
                    stock_minimo: 3,
                    sugestao_compra: true,
                    fornecedores: [],
                    mensagem: 'Erro ao buscar fornecedores'
                });
            }
        }
        
        res.json(sugestoes);
    } catch (err) {
        console.error('Erro no endpoint de sugestões:', err);
        res.status(500).json({ error: err.message });
    }
});

// Servir páginas HTML
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/stock', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'stock.html'));
});

app.get('/compras', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'compras.html'));
});

const PORT = 3000;  // Usa uma porta única para os dois sistemas
app.listen(PORT, () => {
    console.log(`✅ Servidor integrado em http://localhost:${PORT}`);
    console.log(`📦 Stock: http://localhost:${PORT}/stock`);
    console.log(`📊 Compras: http://localhost:${PORT}/compras`);
});