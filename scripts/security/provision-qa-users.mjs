#!/usr/bin/env node
/**
 * Provisionamento de usuários de QA + desativação das contas demo com senha padrão.
 *
 * Uso (com DATABASE_URL apontando para o banco desejado):
 *   node scripts/security/provision-qa-users.mjs            # dry-run: só mostra o que faria
 *   node scripts/security/provision-qa-users.mjs --apply    # grava no banco
 *   node scripts/security/provision-qa-users.mjs --apply --gh   # grava e salva as credenciais
 *                                                              # nos secrets do GitHub Actions
 *
 * Nenhuma senha é impressa no terminal. Sem --gh, as credenciais vão para
 * .qa-credentials.local.json (ignorado pelo git).
 *
 * Requer o Prisma client do schema PostgreSQL: npm run db:generate:prod
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import bcrypt from 'bcryptjs'
import { PrismaClient } from '@prisma/client'

const APPLY = process.argv.includes('--apply')
const TO_GITHUB = process.argv.includes('--gh')

// Contas demo históricas com senha pública (repositório/seed). Só são desativadas
// se AINDA usarem a senha padrão; contas cuja senha já foi trocada ficam intactas.
const DEMO_ACCOUNTS = {
  'admin@diskingressos.com.br': 'Admin@123',
  'vinicius@diskingressos.com.br': 'Produtor@123',
  'financeiro@fep.com.br': 'Financeiro@123',
  'marketing@diskingressos.com.br': 'Marketing@123',
  'operacao@diskingressos.com.br': 'Operacao@123',
  'consulta@diskingressos.com.br': 'Consulta@123',
  'comercial@diskingressos.com.br': 'Comercial@123'
}

// Produtoras isoladas para QA: os testes nunca enxergam dados de clientes reais.
const QA_PRODUCERS = [
  { key: 'A', name: 'QA SafeSaff Produtora A', document: 'QA-SAFESAFF-PRODUTORA-A' },
  { key: 'B', name: 'QA SafeSaff Produtora B', document: 'QA-SAFESAFF-PRODUTORA-B' }
]

const QA_USERS = [
  { secret: 'E2E_ADMIN', name: 'QA Admin', email: 'qa-admin@qa.safesaff.invalid', role: 'admin-master', producer: null },
  { secret: 'E2E_PRODUCER_A', name: 'QA Produtor A', email: 'qa-produtor-a@qa.safesaff.invalid', role: 'producer-admin', producer: 'A' },
  { secret: 'E2E_PRODUCER_B', name: 'QA Produtor B', email: 'qa-produtor-b@qa.safesaff.invalid', role: 'producer-admin', producer: 'B' }
]

const randomPassword = () => `Qa-${crypto.randomBytes(18).toString('base64url')}`

function setGithubSecret(name, value) {
  const r = spawnSync('gh', ['secret', 'set', name], { input: value, encoding: 'utf8', shell: process.platform === 'win32' })
  if (r.status !== 0) throw new Error(`gh secret set ${name} falhou: ${(r.stderr || '').trim()}`)
}

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL não definida. Aponte para o banco alvo antes de rodar.')
    process.exit(1)
  }
  const host = (() => { try { const u = new URL(process.env.DATABASE_URL); return u.host || u.protocol } catch { return '(inválida)' } })()
  console.log(`Banco alvo: ${host}`)
  console.log(APPLY ? 'Modo: APLICAR' : 'Modo: DRY-RUN (nada será gravado; use --apply)')

  const prisma = new PrismaClient()
  try {
    // 1. Contas demo
    console.log('\n[1/3] Contas demo com senha pública')
    for (const [email, defaultPass] of Object.entries(DEMO_ACCOUNTS)) {
      const user = await prisma.user.findUnique({ where: { email } })
      if (!user) { console.log(`  - ${email}: não existe`); continue }
      const stillDefault = await bcrypt.compare(defaultPass, user.passwordHash)
      if (!stillDefault) { console.log(`  - ${email}: senha já alterada, mantida (status ${user.status})`); continue }
      console.log(`  - ${email}: USA SENHA PADRÃO -> ${APPLY ? 'desativada e senha trocada' : 'seria desativada'}`)
      if (APPLY) {
        await prisma.user.update({
          where: { id: user.id },
          data: { status: 'inativo', passwordHash: await bcrypt.hash(randomPassword(), 12) }
        })
      }
    }

    // 2. Produtoras de QA
    console.log('\n[2/3] Produtoras de QA')
    const producerIds = {}
    for (const p of QA_PRODUCERS) {
      const existing = await prisma.producer.findUnique({ where: { document: p.document } })
      if (existing) { producerIds[p.key] = existing.id; console.log(`  - ${p.name}: já existe (id ${existing.id})`); continue }
      if (!APPLY) { console.log(`  - ${p.name}: seria criada`); continue }
      const created = await prisma.producer.create({ data: { name: p.name, document: p.document, status: 'ativo' } })
      producerIds[p.key] = created.id
      console.log(`  - ${p.name}: criada (id ${created.id})`)
    }

    // 3. Usuários de QA (senha nova a cada execução com --apply)
    console.log('\n[3/3] Usuários de QA')
    const credentials = {}
    for (const u of QA_USERS) {
      const producerId = u.producer ? producerIds[u.producer] ?? null : null
      if (!APPLY) { console.log(`  - ${u.email} (${u.role}): seria criado/atualizado com senha nova`); continue }
      const password = randomPassword()
      const passwordHash = await bcrypt.hash(password, 12)
      await prisma.user.upsert({
        where: { email: u.email },
        update: { name: u.name, role: u.role, producerId, status: 'ativo', passwordHash },
        create: { name: u.name, email: u.email, role: u.role, producerId, status: 'ativo', passwordHash }
      })
      credentials[`${u.secret}_EMAIL`] = u.email
      credentials[`${u.secret}_PASSWORD`] = password
      if (producerId) credentials[`${u.secret}_ID`] = String(producerId)
      console.log(`  - ${u.email} (${u.role}${producerId ? `, produtora ${producerId}` : ''}): pronto`)
    }

    if (!APPLY) return
    if (TO_GITHUB) {
      for (const [k, v] of Object.entries(credentials)) setGithubSecret(k, v)
      console.log(`\nSecrets do GitHub atualizados: ${Object.keys(credentials).join(', ')}`)
    } else {
      fs.writeFileSync('.qa-credentials.local.json', JSON.stringify(credentials, null, 2), { mode: 0o600 })
      console.log('\nCredenciais gravadas em .qa-credentials.local.json (não versionado). Nenhuma senha foi impressa.')
    }
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((err) => { console.error(err.message || err); process.exit(1) })
