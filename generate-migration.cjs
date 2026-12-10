const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

try {
    const oldSchema = execSync('git show HEAD:prisma/schema.prisma', { encoding: 'utf8' });
    fs.writeFileSync('old_schema.prisma', oldSchema, 'utf8');
    const sql = execSync('npx prisma migrate diff --from-schema-datamodel old_schema.prisma --to-schema-datamodel prisma/schema.prisma --script', { encoding: 'utf8' });
    const dir = 'prisma/migrations/20261210060000_add_session_version';
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'migration.sql'), sql, 'utf8');
    fs.unlinkSync('old_schema.prisma');
} catch (e) { console.error(e.message); }