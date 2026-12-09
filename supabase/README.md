# Database

Migrations in `migrations/` are applied in filename order. The Supabase GitHub integration runs new ones when they land on `main`. Without the integration, paste them into the SQL Editor in order.

- **Never edit a migration that has already run.** Add a new file instead.
- Exercise library changes: edit `src/data/exercises.ts`, then run `npm run gen:exercises -- <name>`. That writes a new migration upserting the whole library.
- `npm run test:db` applies everything to an in-memory Postgres and checks the row-level security rules.
