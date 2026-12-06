const dbConfig=require('../configs/configs.js').database,
      database = require('../services/database.js'),
      common = require('../services/common.js');

module.exports.find =async (context)=> {
  return await database.simpleExecute(context);
}

module.exports.find0 =async (context)=> {
  const resquery=await database.simpleExecute(context);
  let rows;
  if (dbConfig.dbtype==='mssql') {
    rows=resquery.recordsets[0];
  }
  else if (dbConfig.dbtype==='mysql') {
    rows=resquery[0];
  }
  else if (dbConfig.dbtype==='ora') {
    rows=resquery.rows;
  }
  else if (dbConfig.dbtype==='pg') {
    rows=resquery.rows;
  }
  return rows;
}

module.exports.find2 =async (context,params)=> {
  common.setParamsForSQL(params,context);
  const resquery=await database.simpleExecute(context);
  let rows;
  if (dbConfig.dbtype==='mssql') {
    rows=resquery.recordsets[0];
  }
  else if (dbConfig.dbtype==='mysql') {
    rows=resquery[0];
  }
  else if (dbConfig.dbtype==='ora') {
    rows=resquery.rows;
  }
  else if (dbConfig.dbtype==='pg') {
    rows=resquery.rows;
  }
  return rows;
}

module.exports.find3 =async (data)=> {
  const context={sql:data.sql};
  if (typeof data['params']==='object') {
    common.setParamsForSQL(data.params,context);
  }
  /*console.log('sql',context.sql);
  console.log('params',context.params);*/
  return await database.simpleExecute(context);
}

module.exports.find4 =async (data)=> {
  const context={sql:data.sql};
  if (typeof data['params']==='object') {
    common.setParamsForSQL(data.params,context);
  }
  const resquery=await database.simpleExecute(context);
  let rows;
  if (dbConfig.dbtype==='mssql') {
    rows=resquery.recordsets[0];
  }
  else if (dbConfig.dbtype==='mysql') {
    rows=resquery[0];
  }
  else if (dbConfig.dbtype==='ora') {
    rows=resquery.rows;
  }
  else if (dbConfig.dbtype==='pg') {
    rows=resquery.rows;
  }
  return rows;
}
