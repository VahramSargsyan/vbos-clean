// Synthetic proof only; never point at an existing VBOS database.
import pg from 'pg';
import {createGateway} from './gateway.mjs';
import {pgAuthority} from './pg-authority.mjs';
import {poolConfig, verifyRuntimeRole} from './runtime-config.mjs';
async function main(){
 const pool=new pg.Pool(poolConfig(process.env));
 pool.on('error',()=>console.log(JSON.stringify({event:'authority-connection-error'})));
 try { await verifyRuntimeRole(pool); }
 catch { await pool.end().catch(()=>{}); throw Error('runtime-preflight-failed'); }
 const server=createGateway({readState:pgAuthority(pool),signingKey:process.env.AI_PROOF_SIGNING_KEY,audit:e=>console.log(JSON.stringify(e))});
 server.listen(Number(process.env.PORT||8080),'0.0.0.0');
}
main().catch(()=>{console.error(JSON.stringify({event:'startup-denied'}));process.exitCode=1;});
