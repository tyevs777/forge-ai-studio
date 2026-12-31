import "dotenv/config";
import {Pool} from "pg";
const connectionString=process.env.MIGRATION_DATABASE_URL??process.env.DATABASE_URL;
const password=process.env.FORGE_APP_PASSWORD;
if(!connectionString)throw new Error("Set MIGRATION_DATABASE_URL (preferred) or DATABASE_URL before creating the runtime role.");
const pool=new Pool({connectionString,max:1,connectionTimeoutMillis:5_000,ssl:process.env.DATABASE_SSL==="true"?{rejectUnauthorized:true}:undefined,application_name:"forge-ai-studio-runtime-role"});
async function main(){
 const client=await pool.connect();
 try{
  await client.query("BEGIN");
  const existing=await client.query<{rolsuper:boolean;rolcreatedb:boolean;rolcreaterole:boolean;rolinherit:boolean;rolcanlogin:boolean;rolreplication:boolean;rolbypassrls:boolean}>("SELECT rolsuper,rolcreatedb,rolcreaterole,rolinherit,rolcanlogin,rolreplication,rolbypassrls FROM pg_roles WHERE rolname='forge_app'");
  if(existing.rowCount===0){
   if(!password)throw new Error("Set FORGE_APP_PASSWORD to create the forge_app runtime role.");
   const statement=await client.query<{stmt:string}>("SELECT format('CREATE ROLE forge_app LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS',$1::text) AS stmt",[password]);
   await client.query(statement.rows[0].stmt);
   console.log("CREATED forge_app");
  }else{
   const currentRole=await client.query<{rolsuper:boolean}>("SELECT rolsuper FROM pg_roles WHERE rolname=current_user");
   const isSuperuser=currentRole.rows[0]?.rolsuper===true;
   const role=existing.rows[0];
   const leastPrivilege=!role.rolsuper&&!role.rolcreatedb&&!role.rolcreaterole&&!role.rolinherit&&role.rolcanlogin&&!role.rolreplication&&!role.rolbypassrls;
   if(isSuperuser)await client.query("ALTER ROLE forge_app NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS");
   else if(!leastPrivilege)throw new Error("forge_app has elevated role attributes; run role setup as a PostgreSQL superuser to safely constrain it.");
   console.log("VERIFIED forge_app");
  }
  const database=await client.query<{name:string}>("SELECT current_database() AS name");
  const grantConnect=await client.query<{stmt:string}>("SELECT format('GRANT CONNECT ON DATABASE %I TO forge_app',$1::text) AS stmt",[database.rows[0].name]);
  await client.query(grantConnect.rows[0].stmt);
  await client.query("GRANT USAGE ON SCHEMA public TO forge_app");
  await client.query("GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO forge_app");
  await client.query("GRANT USAGE,SELECT,UPDATE ON ALL SEQUENCES IN SCHEMA public TO forge_app");
  await client.query("GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO forge_app");
  await client.query("ALTER DEFAULT PRIVILEGES FOR ROLE forge_migrator IN SCHEMA public GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO forge_app");
  await client.query("ALTER DEFAULT PRIVILEGES FOR ROLE forge_migrator IN SCHEMA public GRANT USAGE,SELECT,UPDATE ON SEQUENCES TO forge_app");
  await client.query("ALTER DEFAULT PRIVILEGES FOR ROLE forge_migrator IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO forge_app");
  await client.query("COMMIT");
 }catch(error){await client.query("ROLLBACK");throw error;}
 finally{client.release();}
}
main().catch(error=>{console.error("Runtime role setup failed.",error);process.exitCode=1;}).finally(async()=>pool.end());
