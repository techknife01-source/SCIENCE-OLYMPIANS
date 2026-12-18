# Science Olympians — Online Examination & Learning Platform

**Tagline:** Learn. Practice. Compete. Excel.

## Architecture Overview
- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Recharts, KaTeX, Lucide React
- **Backend:** Node.js + Express (`server.ts`, `server/app.ts`)
- **Database:** Embedded relational SQLite via `node:sqlite` (`data/science_olympians.db`) with WAL mode, foreign keys, and indexed tables
- **Reports & Imports:** Server-side PDF generation (`pdfkit`) and Excel `.xlsx` / `.csv` parsing and export (`exceljs`)

## Database Schema Summary
- `classes`, `subjects`, `chapters`: Academic taxonomy (Classes 6–12, Physics, Chemistry, Biology, Mathematics, Astronomy).
- `users`: Role-verified accounts (`student`, `teacher`, `admin`) with `scrypt` per-user salted password hashes and `active`/`pending`/`suspended` statuses.
- `questions`: 7 question types (`single_mcq`, `multiple_mcq`, `true_false`, `fill_blank`, `match_following`, `numerical`, `image_mcq`) with KaTeX formula support.
- `examinations`, `exam_questions`, `exam_assignments`: Exam configuration, timed windows, negative marking, randomization, proctoring thresholds, and result publication modes.
- `exam_attempts`, `results`, `security_events`, `certificates`: Active attempt tracking, server-graded analytics, immutable anti-cheat event logs, and verifiable merit certificates.
- `notices`, `study_materials`, `daily_quiz`, `support_messages`, `audit_logs`, `system_settings`.

## Environment Configuration
Copy `.env.example` to `.env`:
- `SESSION_SECRET`: 32+ char secret for HMAC-SHA256 session tokens (auto-generated in memory if omitted).
- `ADMIN_BOOTSTRAP_PASSCODE`: Optional passcode required when claiming the initial administrator account via `/api/auth/admin-setup`.

## Security Highlights
1. **No hardcoded admin credentials**: First-run administrator setup claims and hashes credentials via `scrypt` and locks permanently once an admin exists.
2. **Strict Server-Side RBAC**: Every `/api/student/*`, `/api/teacher/*`, and `/api/admin/*` route verifies HMAC-signed bearer tokens / `HttpOnly` cookies and checks role + active status against the database.
3. **Answer-Key Isolation**: `/api/student/exams/:examId/start` strips `correctAnswer` and `explanation` fields. Answers are graded server-side and explanations are only returned when `results_published` is enabled.
4. **Rate Limiting & CSRF Protection**: Auth and examination endpoints enforce sliding-window rate limits and `X-Requested-With` / `Origin` checks on mutations.

## Commands
- `npm install` — Install dependencies
- `npm run dev` — Start Express + Vite dev server on port 3000
- `npm run build` — Build frontend bundle to `dist/`
- `npm start` — Run production server (`tsx server.ts`)
- `npx --yes tsx --test src/shared/examEngine.test.ts server/api.test.ts` — Run unit and API integration tests
