const app = require('./app');
const { pool } = require('./db');

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(`✅ Servidor integrado em http://localhost:${PORT}`);
    console.log(`📦 Stock: http://localhost:${PORT}/stock`);
    console.log(`📊 Compras: http://localhost:${PORT}/compras`);
});

pool.query('SELECT 1')
    .then(() => console.log('✅ MySQL conectado'))
    .catch((err) => console.error('❌ Erro MySQL:', err.message));
