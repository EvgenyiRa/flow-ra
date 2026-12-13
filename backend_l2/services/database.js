const configs=require('../configs/configs.js'),
      dbConfig = configs.database,
      query = require('../db_apis/query.js');

let sql,poolPromise,oracledb;

module.exports.close=async ()=> {
  if (dbConfig.dbtype==='mssql') {
    await poolPromise.close();
  }
  else if (dbConfig.dbtype==='ora') {
    await oracledb.getPool().close();
  }
  else if (dbConfig.dbtype==='mysql') {
    console.log('mysql pool close');
  }
  else if (dbConfig.dbtype==='pg') {
    const pgClose=()=>{
      return new Promise(async (resolve) => {
        poolPromise.end(() => {
          resolve(true);
        })
      })  
    }
    await pgClose();    
    console.log('pool Postgres has ended')
  }
  
}

function getParamsOut(result,params_out) {
  if (Array.isArray(params_out)) {
    params_out.forEach((el) => {
        if (['varchar','nvarchar','char','nchar'].indexOf(el.type)>-1) {
          let type;
          if (el.type==='varchar') {
              if (!!el.length) {
                type=sql.VarChar(el.length);
              }
              else {
                type=sql.VarChar;
              }
          }
          else if (el.type==='nvarchar') {
              if (!!el.length) {
                type=sql.NVarChar(el.length);
              }
              else {
                type=sql.NVarChar;
              }
          }
          else if (el.type==='char') {
              if (!!el.length) {
                type=sql.Char(el.length);
              }
              else {
                type=sql.Char;
              }
          }
          else if (el.type==='nchar') {
              if (!!el.length) {
                type=sql.NChar(el.length);
              }
              else {
                type=sql.NChar;
              }
          }
          result.output(el.name, type,((!!el.value)?el.value:null));
        }
        else if (el.type==='bigint') {
          result.output(el.name, sql.BigInt,((!!el.value)?el.value:null));
        }
        else if (el.type==='int') {
          result.output(el.name, sql.Int,((!!el.value)?el.value:null));
        }
        else if (el.type==='float') {
          result.output(el.name, sql.Float,((!!el.value)?el.value:null));
        }
        if (['numeric','decimal'].indexOf(el.type)>-1) {
          let type;
          if ((!!el.precision) & (!!!el.scale)) {
              if (el.type==='numeric') {
                sql.Numeric(el.precision);
              }
              else if (el.type==='decimal') {
                sql.Decimal(el.precision);
              }
          }
          else if ((!!el.precision) & (!!el.scale)) {
            if (el.type==='numeric') {
              sql.Numeric(el.precision,el.scale);
            }
            else if (el.type==='decimal') {
              sql.Decimal(el.precision,el.scale);
            }
          }
          else {
            if (el.type==='numeric') {
              sql.Numeric;
            }
            else if (el.type==='decimal') {
              sql.Decimal;
            }
          }
          result.output(el.name, type,((!!el.value)?el.value:null));
        }
    })
  }
  return result;
}

function simpleExecute(context) {
  if (dbConfig.dbtype==='mssql') {
    return new Promise(async (resolve, reject) => {
      let statement=context.sql,
          binds = {};
      if (!!context.params) {
          binds=context.params;
      }
      try {
        let result = poolPromise.request();
        for (var prop in binds) {
          result.input(prop,binds[prop]);
        }
        result=getParamsOut(result,context.params_out);
        result=await result.query(statement);
        //resolve(result.recordset);
        resolve(result);
      } catch (err) {
        reject(err);
      }
    });
  }
  else if (dbConfig.dbtype==='mysql') {
    return new Promise(async (resolve, reject) => {
      let statement=context.sql,
          binds = [];
      if (!!context.params) {
          binds=context.params;
      }
      try {
        const result = await poolPromise.execute(statement,binds);
        resolve(result);
      } catch (err) {
        reject(err);
      }
    });
  }
  else if (dbConfig.dbtype==='ora') {
    return new Promise(async (resolve, reject) => {
      let conn,
          statement=context.sql,
          binds = {},
          opts = {};
      if (!!context.opts) {
          opts=context.opts;
      }
      opts.outFormat = oracledb.OUT_FORMAT_OBJECT;
      opts.autoCommit = true;
      if (!!context.params) {
          binds=context.params;
      }
      try {
        conn = await oracledb.getConnection();
        const result = await conn.execute(statement, binds, opts);
        resolve(result);
      } catch (err) {
        reject(err);
      } finally {
        if (conn) { // conn assignment worked, need to close
          try {
            await conn.close();
          } catch (err) {
            console.log(err);
          }
        }
      }
    });
  }
  else if (dbConfig.dbtype==='pg') {
    return new Promise(async (resolve, reject) => {
      let statement=context.sql,
          binds = [];
      if (!!context.params) {
          binds=context.params;
      }
      try {
        var isManualCommit=(typeof context.isManualCommit==='boolean')?context.isManualCommit:false,
            conn,
            isRelease=false;
        if (isManualCommit) {
          delete context.isManualCommit;            
          conn=await poolPromise.connect();
          await conn.query('BEGIN');
          var resDB=await conn.query(statement,binds);                  
          let timeoutId;
          //Завершение захватывается до первого await. После автоотката COMMIT обязан вернуть ошибку.
          const finishManual=async (sqlEnd,beforeCommit)=>{
            if (isRelease) {
              if (sqlEnd==='COMMIT') {
                throw new Error('Транзакция уже завершена');
              }
              return;
            }
            isRelease=true;
            clearTimeout(timeoutId);
            let discard;
            try {
              const value=(beforeCommit)?await beforeCommit(conn):undefined;
              const done=await conn.query(sqlEnd);
              if ((sqlEnd==='COMMIT') && (done.command!=='COMMIT')) {
                throw new Error('PostgreSQL не подтвердил COMMIT');
              }
              return value;
            } catch (err) {
              try {
                await conn.query('ROLLBACK');
              } catch (errRollback) {
                discard=errRollback;
              }
              throw err;
            } finally {
              conn.release(discard);
            }
          };
          const manualCommit=(beforeCommit)=>finishManual('COMMIT',beforeCommit),
                manualRollback=()=>finishManual('ROLLBACK');
          resolve({resDB,manualCommit,manualRollback});
          timeoutId=setTimeout(async ()=>{
            try {
              await finishManual('ROLLBACK');
            } catch (err) {
              console.error('database manualCommit timeout rollback err',err);
            }
          },30000);
        }
        else {  
          const result = await poolPromise.query(statement,binds);
          resolve(result);
        }  
      } catch (err) {
        if ((isManualCommit) && (conn) && (!isRelease)) {
          isRelease=true;
          let discard;
          try {
            await conn.query('ROLLBACK');
          } catch (e) {
            discard=e;
            console.log(e);
          } finally {
            try {
              conn.release(discard);
            } catch (e) {
              console.log(e);
            }
          }
        }
        reject(err);
      }
    });
  }
}

module.exports.simpleExecute = simpleExecute;

// Короткие операции в одной сессии PostgreSQL. В activateSession ожидание Redis ограничено таймаутом.
module.exports.transaction=async (work)=>{
  const conn=await poolPromise.connect();
  let discard;
  try {
    await conn.query('BEGIN');
    const result=await work(conn);
    const done=await conn.query('COMMIT');
    if (done.command!=='COMMIT') {
      throw new Error('PostgreSQL не подтвердил COMMIT');
    }
    return result;
  } catch (err) {
    try {
      await conn.query('ROLLBACK');
    } catch (errRollback) {
      discard=errRollback;
    }
    throw err;
  } finally {
    conn.release(discard);
  }
};

function doubleExecute(context) {
  if (dbConfig.dbtype==='mssql') {
    return new Promise(async (resolve, reject) => {
      try {
        let execresult = poolPromise.request();
        let result={};
        result.execout=await execresult.batch(context.execsql);
        if (!!context.sql) {
          let resultsql = poolPromise.request();
          if (!!context.query_params) {
            for (var prop in context.query_params) {
              resultsql.input(prop,context.query_params[prop]);
            }
          }
          resultsql=getParamsOut(resultsql,context.query_params_out);
          resultsql=await resultsql.query(context.sql);
          result.sqlout=resultsql;
        }
        resolve(result);
      } catch (err) {
        reject(err);
      }
    });
  }
  else if (dbConfig.dbtype==='mysql') {
    return new Promise(async (resolve, reject) => {
      let statement=context.execsql,
          binds = [];
      try {
        const conn=await poolPromise.getConnection();
         try  {
            const result=[];
            for (var i = 0; i < statement.length; i++) {
              binds = [];
              const item=statement[i];
              if (!!item.params) {
                  binds=item.params;
              }
              const resultOne=await conn.execute(item.sql,binds);
              result.push(resultOne);
            }
            conn.release();
            resolve(result);
         } catch (err) {
           conn.release();
           reject(err);
         }
       //});
      } catch (err) {
        reject(err);
      }
    });
  }
  else if (dbConfig.dbtype==='ora') {
    return new Promise(async (resolve, reject) => {
      let conn;
      if (!!!context.opts) {
        context.opts={};
        context.opts.outFormat = oracledb.OUT_FORMAT_OBJECT;
        context.opts.autoCommit = true;
      }
      let execbinds = Object.assign({}, context.exec_params_in);
      if (!!context.exec_params_out) {
        context.exec_params_out.forEach(function(item) {
            execbinds[item.name]= {
                              dir: oracledb.BIND_OUT
                            };
            if (item.type=='number') {
                execbinds[item.name]['type']=oracledb.NUMBER;
            }
            else if (item.type=='string') {
                execbinds[item.name]['type']=oracledb.STRING;
            }
            else if (item.type=='blob') {
                execbinds[item.name]['type']=oracledb.BLOB;
            }
            else if (item.type=='buffer') {
                execbinds[item.name]['type']=oracledb.BUFFER;
            }
            else if (item.type=='clob') {
                execbinds[item.name]['type']=oracledb.CLOB;
            }
            else if (item.type=='cursor') {
                execbinds[item.name]['type']=oracledb.CURSOR;
            }
            else if (item.type=='date') {
                execbinds[item.name]['type']=oracledb.DATE;
            }
            else if (item.type=='default') {
                execbinds[item.name]['type']=oracledb.DEFAULT;
            }
            else if (item.type=='nclob') {
                execbinds[item.name]['type']=oracledb.NCLOB;
            }
            else {
               execbinds[item.name]['type']=oracledb.STRING;
            }
        });
      }

      try {
        conn = await oracledb.getConnection();
        let result={};
        //console.log('execbinds',execbinds);
        const execresult = await conn.execute(context.execsql, execbinds, context.opts);
        if (!!context.exec_params_out) {
            result.execout=execresult.outBinds;
        }
        else {
            result.execout='ok';
        }
        if (!!context.sql) {
          const queryresult = await conn.execute(context.sql, context.query_params, context.opts);
          result.sqlrows=queryresult.rows;
        }
        resolve(result);
      } catch (err) {
        reject(err);
      } finally {
        if (conn) { // conn assignment worked, need to close
          try {
            await conn.close();
          } catch (err) {
            console.log(err);
          }
        }
      }
    });
  }
  else if (dbConfig.dbtype==='pg') {
    return new Promise(async (resolve, reject) => {
      let statement=context.execsql,
          binds = [],
          conn;
      try {
        conn=await poolPromise.connect();
        await conn.query('BEGIN');
        const result=[];
        for (var i = 0; i < statement.length; i++) {
          binds = [];
          const item=statement[i];
          if (!!item.params) {
            binds=item.params;
          }
          const resultOne=await conn.query(item.sql,binds);
          result.push(resultOne);
        }
        await conn.query('COMMIT');
        resolve(result);
      } catch (err) {
        if (conn) {
          try {
            await conn.query('ROLLBACK');
          } catch (e) {
            console.log(e);
          }
        }
        reject(err);
      } finally {
        if (conn) {
          try {
            conn.release();
          } catch (e) {
            console.log(e);
          }
        }
      }
    });
  }
}

module.exports.doubleExecute = doubleExecute;


const dataTypesPg={};
module.exports.initialize =async ()=>{
  let result=true;
  if (dbConfig.dbtype==='mssql') {
      sql = require('mssql');
      try {
        poolPromise = await (new sql.ConnectionPool(dbConfig.pool)).connect();
        console.log('Connected to MSSQL');        
      } catch (err) {
        result=false;
        console.log('MSSQL Connection Failed! Bad Config: ', err)
      }
  }
  else if (dbConfig.dbtype==='mysql') {
      sql = require('mysql2/promise');
      try {
        poolPromise = sql.createPool(dbConfig.pool);
        const conn=await poolPromise.getConnection();        
        console.log('Connected to MYSQL');
        conn.release();
      } catch (err) {
        result=false;
        console.log('MYSQL Connection Failed! Bad Config: ', err)
      }
  }
  else if (dbConfig.dbtype==='ora') {
      oracledb=require('oracledb');
      try {
        await oracledb.createPool(dbConfig.pool);
        oracledb.fetchAsString = [ oracledb.CLOB ];
      } catch (err) {
        result=false;
        console.log('Error create pool ora',err);
      }
  }
  else if (dbConfig.dbtype==='pg') {
      const { Pool,types } = require('pg');
      try {
        types.setTypeParser(types.builtins.NUMERIC, parseFloat);
        types.setTypeParser(types.builtins.FLOAT4, parseFloat);
        types.setTypeParser(types.builtins.FLOAT8, parseFloat);
        types.setTypeParser(types.builtins.INT8, parseInt);
        types.setTypeParser(types.builtins.INT2, parseInt);
        types.setTypeParser(types.builtins.INT4, parseInt);
        poolPromise=new Pool(dbConfig.pool);
        const client=await poolPromise.connect();
        console.log('Connected to PostgreSQL');
        const dataTypesRes = await client.query(
          `SELECT oid, typname 
             FROM pg_type 
            WHERE typtype = 'b'
            ORDER BY typname`);
        dataTypesRes.rows.forEach(row => {
          dataTypesPg[row.oid] = row.typname;
        });
        client.release();  
      } catch (err) {
        result=false;
        console.log('PostgreSQL connection Failed! Bad Config: ', err)
      }
  }
  return result;
}
module.exports.getDataTypesPg=()=>{
  return dataTypesPg;
}


async function authUser(rows,context) {
  const user_obj={
          ip:context.ip,
          id: rows[0]['USER_ID'],
          login:rows[0]['LOGIN'],
          fio:rows[0]['FIO'],
          email:rows[0]['EMAIL'],
          phone:rows[0]['PHONE'],
          sex:rows[0]['SEX'],
          birthday:rows[0]['BIRTHDAY'],
          last_menu:rows[0]['LAST_MENU'],
          existPP:rows[0]['EXIST_PP'],
          hash:rows[0]['USER_HASH']          
        };
  delete context.ip;
  if (!!context.keySocket) {
    user_obj.keySocket=context.keySocket;
    delete context.keySocket;
  }
  //получаем права пользователя
  if (dbConfig.dbtype!=='pg') {
     context.sql=`SELECT UR.RIGHT_ID,R.NAME RIGHT_NAME,R.SYSNAME RIGHT_SYSNAME `;
   }
  else {
     //для PostgreSQL принудительно устанавливаем верхний регистр наименования полей
     //для унификации авторизации
     context.sql=`SELECT UR.RIGHT_ID "RIGHT_ID",R.NAME "RIGHT_NAME",R.SYSNAME "RIGHT_SYSNAME" `;
   }
  context.sql+=`FROM rep_users U
                  JOIN rep_users_rights UR
                    ON UR.USER_ID=U.USER_ID
                  JOIN rep_rights R
                    ON R.RIGHTS_ID=UR.RIGHT_ID
                 WHERE U.USER_ID=`;
  if (dbConfig.dbtype==='mssql') {
    context.sql+=`@user_id`;
  }
  else if (dbConfig.dbtype==='mysql') {
     context.sql+=`?`;
  }
  else if (dbConfig.dbtype==='ora') {
     context.sql+=`:user_id`;
  }
  else if (dbConfig.dbtype==='pg') {
     context.sql+=`$1`;
  }
  try {
    if (['mysql','pg'].indexOf(dbConfig.dbtype)>-1) {
        context.params=[rows[0]['USER_ID']];
    }
    else {
        context.params={user_id:rows[0]['USER_ID']};
    }
    const resquery = await query.find(context);
    let rowsR;
    if (dbConfig.dbtype==='mssql') {
      rowsR=resquery.recordsets[0];
    }
    else if (dbConfig.dbtype==='mysql') {
       rowsR=resquery[0];
    }
    else if (dbConfig.dbtype==='ora') {
       rowsR=resquery;
    }
    else if (dbConfig.dbtype==='pg') {
      rowsR=resquery.rows;
      //добавляем инфу о фото пользователя
      var resPhotoDB = await query.find0({
        sql:`SELECT p.id 
               FROM rep_users_photo p
              WHERE USER_ID=$1
              ORDER BY COALESCE(p.gen,0) DESC, p.id desc`,
        params:[rows[0]['USER_ID']]
      });
      user_obj.photo=resPhotoDB.map(item=>item.id);
    }
    if (rowsR.length>0) {
      user_obj.rights=rowsR;
    }
    else {
      user_obj.rights=false;
    }
  } catch (err) {
    console.log(err);
    user_obj.rights=false;
  }

   return user_obj;
}

module.exports.authUser = authUser;

const authWSC=async (dataP)=>{
  const result={};
  try {
    let context = {};
    const contextE={execsql:[]};
    context.params=[dataP.repUserId,dataP.login,dataP.keySocket];
    context.sql=`INSERT INTO rep_users_control
                            (rep_users_id,login,last_keysocket)
                      VALUES (?,?,?)
                ON DUPLICATE KEY UPDATE last_keysocket=VALUES(last_keysocket)`;
    contextE.execsql.push(context);
    context={};
    context.params=[dataP.repUserId,dataP.login];
    //получаем ограничения пользователя
    context.sql=`SELECT U.ID,
                        U.UID,
                  	    L.TIME_ALL
                  FROM rep_users RU
                  JOIN rep_users_control U
                    ON RU.USER_ID=U.REP_USERS_ID
                  LEFT JOIN rep_usr_cntrl_sys_lim  L
                    ON U.ID=L.REP_USERS_CONTROL_ID
                  WHERE U.REP_USERS_ID=?
                  AND U.LOGIN=?`;
    contextE.execsql.push(context);
    context={...context};
    context.sql=`SELECT L.PRC_NAME,
                        L.LIM
                  FROM rep_usr_cntrl_prc_lim   L
                  JOIN rep_users_control U
                    ON U.ID=L.REP_USR_CNTRL_ID
                  JOIN rep_users RU
                    ON RU.USER_ID=U.REP_USERS_ID
                 WHERE U.REP_USERS_ID=?
                   AND U.LOGIN=?`;
    contextE.execsql.push(context);
    const resquery = await doubleExecute(contextE);
    //проверяем ограничения
    let rows=resquery[1][0];
    if (rows.length>0) {
      result.rucID=+rows[0]['ID'];
      const timeAll=parseInt(rows[0]['TIME_ALL']);
      if (!isNaN(timeAll)) {
        result.lims={
          sys:{'TIME_ALL':timeAll,'REP_USERS_CONTROL_ID':rows[0]['UID']},
          proc:[]
        };
        rows=resquery[2][0];
        rows.forEach((item) => {
          result.lims.proc.push({
            'PRC_NAME':item["PRC_NAME"],
            'LIM':item["LIM"]
          })
        });
      }
    }
    //let rows=resquery.recordsets[0];
  } catch (err) {
    console.log('Err authWSC',err);
  }
  return result;
}
module.exports.authWSC=authWSC;

module.exports.getPoolPromise=()=>{
  return poolPromise;
}

const quotesDb=(dbConfig.dbtype==='mssql')?['[',']']:['"','"'];
module.exports.getQuotes=(nameCol)=>{
  return `${quotesDb[0]}${nameCol}${quotesDb[1]}`
}

const paramsDef=(['ora','mssql'].indexOf(dbConfig.dbtype)>-1)?{}:[];
module.exports.getParamsDef=()=>{
  return paramsDef;
}

const concat=(['ora','pg'].indexOf(dbConfig.dbtype)>-1)?'||':"+";
module.exports.getConcat=()=>{
  return concat;
}
