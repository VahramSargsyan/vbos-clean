// Synthetic-only adapter. The pool must use a dedicated reader login on the isolated test DB.
import {parseState} from './gateway.mjs';
export const READ_SQL = "SELECT state FROM aigw01_proof.authority WHERE singleton = true AND NOT pg_is_in_recovery() AND current_setting('transaction_read_only') = 'on'";
export function pgAuthority(pool){
  if(!pool || typeof pool.query !== 'function') throw Error('pool-required');
  return async ()=>{
    // A single statement obtains one committed snapshot. No read replica, cached allow or fallback.
    const result=await pool.query({text:READ_SQL,values:[],query_timeout:1500});
    if(result.rowCount!==1 || result.rows.length!==1) throw Error('authority-row-count');
    return parseState(JSON.stringify(result.rows[0].state));
  };
}
