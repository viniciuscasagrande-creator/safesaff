/**
 * Detecção centralizada do ambiente de execução da API.
 *
 * Produção = deploy de produção da Vercel (VERCEL_ENV=production) ou qualquer
 * runtime com NODE_ENV=production fora da Vercel (ex.: Railway / cloud:start).
 * Previews da Vercel (VERCEL_ENV=preview) e o ambiente local não são produção.
 */
export function isProductionRuntime(): boolean {
  if (process.env.VERCEL_ENV) return process.env.VERCEL_ENV === 'production'
  return process.env.NODE_ENV === 'production'
}

/**
 * Contas demo (senha fixa) só podem existir fora de produção.
 * Local: habilitadas por padrão (desligue com ALLOW_DEMO_ACCOUNTS=false).
 * Preview/homologação: somente com ALLOW_DEMO_ACCOUNTS=true.
 * Produção: sempre desabilitadas, independentemente de flags.
 */
export function demoAccountsEnabled(): boolean {
  if (isProductionRuntime()) return false
  const flag = process.env.ALLOW_DEMO_ACCOUNTS
  if (flag === 'true') return true
  if (flag === 'false') return false
  return !process.env.VERCEL_ENV && process.env.NODE_ENV !== 'production'
}
