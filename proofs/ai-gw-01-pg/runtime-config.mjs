// Strict synthetic identity and database boundary; no TLS downgrade.
const DB=/^aigw01_proof_[a-z0-9_]{1,35}$/;
export const READER='aigw01_proof_runtime';
export function poolConfig(env){
 const {AI_PROOF_DATABASE_URL:u,AI_PROOF_EXPECTED_DB:db,AI_PROOF_SIGNING_KEY:key}=env;
 if(!u||!DB.test(db??'')||!(/^[a-f0-9]{64}$/).test(key??''))throw Error('missing-proof-configuration');
 const url=new URL(u);
 if(!['postgres:','postgresql:'].includes(url.protocol)||decodeURIComponent(url.pathname.slice(1))!==db||decodeURIComponent(url.username)!==READER||!url.password||!url.hostname||url.search||url.hash)throw Error('invalid-proof-database-config');
 return {connectionString:u,ssl:{rejectUnauthorized:true},max:2,connectionTimeoutMillis:1500,statement_timeout:1000,query_timeout:1500,options:'-c default_transaction_read_only=on'};
}
export const ROLE_SQL=`SELECT current_user = 'aigw01_proof_runtime' AND session_user = current_user
 AND current_database() ~ '^aigw01_proof_[a-z0-9_]{1,35}$'
 AND NOT pg_is_in_recovery() AND current_setting('transaction_read_only') = 'on'
 AND pg_has_role(current_user,'aigw01_proof_reader','MEMBER')
 AND NOT pg_has_role(current_user,'aigw01_proof_controller','MEMBER')
 AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls))
 AND has_table_privilege(current_user,'aigw01_proof.authority','SELECT')
 AND NOT has_table_privilege(current_user,'aigw01_proof.authority','INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
 AND NOT has_function_privilege(current_user,'aigw01_proof.set_state(jsonb)','EXECUTE')
 AND NOT has_schema_privilege(current_user,'aigw01_proof','CREATE') AS allowed`;
export async function verifyRuntimeRole(pool){
 const r=await pool.query({text:ROLE_SQL,query_timeout:1500});
 if(r.rowCount!==1||r.rows[0]?.allowed!==true)throw Error('runtime-role-denied');
}
