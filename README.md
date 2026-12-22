# 📦 Integrated Stock & Purchasing Manager

A small business back-office that unifies **inventory** and **purchasing** in one platform.
Track products and stock levels, manage suppliers and purchase orders, and get **automatic
buy suggestions** for items running low — built with **Node.js, Express and MySQL**.

[![CI](https://github.com/eslobas/stock-and-order-manager/actions/workflows/ci.yml/badge.svg)](https://github.com/eslobas/stock-and-order-manager/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/Node.js-20+-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-4-000000?logo=express&logoColor=white)
![MySQL](https://img.shields.io/badge/MySQL-8-4479A1?logo=mysql&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-blue)

> This repository consolidates two earlier projects (`Stock-Manager` and `order_manager`)
> into a single integrated platform.

---

## ✨ Features

- **Inventory** — CRUD for products, quick search, quantity adjustments, and a **low-stock view**.
- **Suppliers** — manage suppliers and see per-supplier statistics.
- **Purchase orders** — create orders with line items, track state (pending → received) and
  delivery dates; receiving an order updates stock.
- **Integration** — `/api/integracao/sugestoes-compra` cross-references low stock with supplier
  data to suggest what (and from whom) to buy. This is the reason the two systems were merged.

## 🧱 Architecture

```
Browser (HTML pages)  ──fetch──▶  Express REST API  ──┬─▶ MySQL: gestao_stock   (produtos)
public/index|stock|compras        app.js             └─▶ MySQL: gestao_compras (fornecedores,
                                                              compras, compra_itens)
```

- `app.js` — routes and central error handling · `compras.js` — purchasing rules · `db.js` — pool and
  transactions · `server.js` — entry point.
- The two databases live on the same MySQL server and are reached through **one connection**, so a
  purchase and its stock movement commit or roll back **together**.
- Editing a received order applies only the **net difference** to stock. Removing everything and
  adding it back would resurrect units that had already been used.

## 🔌 API (overview)

| Area | Endpoints |
|------|-----------|
| Stock | `GET/POST/PUT/DELETE /api/stock/produtos`, `GET /api/stock/produtos/busca/:termo`, `PATCH /api/stock/produtos/:id/quantidade`, `GET /api/stock/produtos/baixo-stock` |
| Suppliers | `GET/POST/PUT/DELETE /api/fornecedores`, `GET /api/fornecedores/stats` |
| Purchasing | `GET/POST/PUT/DELETE /api/compras`, `GET /api/compras/:id`, `GET /api/compras/stats/estados` |
| Integration | `GET /api/integracao/sugestoes-compra` |

## 🚀 Getting started

**Prerequisites:** Node.js 20+ and MySQL 8.

```bash
npm install

mysql -u root -p < schema.sql      # creates both databases + tables

cp .env.example .env               # set DB credentials

npm run dev                        # http://localhost:3000
#   /stock     → inventory UI
#   /compras   → purchasing UI
```

## 🧪 Tests

```bash
npm test        # needs a MySQL server; uses its own teste_* databases and drops them at the end
```

Covers purchase validation, stock movements (receive, edit, revert, concurrent orders), rollback on
failure and buy suggestions. CI runs the same suite against MySQL 8.4.

## ⚙️ Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` | HTTP port |
| `DB_HOST` | `localhost` | MySQL host |
| `DB_PORT` | `3306` | MySQL port |
| `DB_USER` / `DB_PASSWORD` | `root` / `` | MySQL credentials |
| `DB_STOCK_NAME` | `gestao_stock` | Inventory database |
| `DB_COMPRAS_NAME` | `gestao_compras` | Purchasing database |

## 🛠️ Tech stack

**Backend** · Node.js · Express · mysql2 (pools, parameterised queries, transactions) ·
**Database** · MySQL (two databases) · **Frontend** · HTML · CSS · vanilla JavaScript

## 🗺️ Roadmap

- [ ] Authentication & user roles
- [ ] Unit price / cost tracking on products
- [ ] Dashboards (spend per supplier, stock turnover)

---

<sub>Full-stack project: REST API design, relational modelling across domains, and cross-domain integration logic.</sub>
