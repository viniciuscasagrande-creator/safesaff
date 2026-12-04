import jwt from 'jsonwebtoken'
export type TokenUser={id:number;name:string;email:string;role:string;producerId:number|null}
import { isProductionRuntime } from './runtime-env.js'

// Em produção a API se recusa a subir sem JWT_SECRET forte: um segredo padrão
// conhecido permitiria forjar tokens de qualquer usuário.
function resolveJwtSecret(): string {
  const value = process.env.JWT_SECRET
  if (value && value.length >= 32) return value
  if (isProductionRuntime()) {
    throw new Error('[SEGURANÇA CRÍTICA] JWT_SECRET ausente ou com menos de 32 caracteres em produção.')
  }
  return value || 'dev-secret-change-me'
}
const secret=resolveJwtSecret()
export function signToken(user:TokenUser){return jwt.sign(user,secret,{expiresIn:'8h'})}
export function verifyToken(token:string){return jwt.verify(token,secret) as TokenUser}
export function globalAdmin(role:string){return role==='admin-master'||role==='admin'}
