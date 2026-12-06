const dbConfig=require('../configs/configs.js').database,
      database = require('../services/database.js'),
      common = require('../services/common.js');

module.exports.find=async (context)=> {
  const result = await database.doubleExecute(context);

  return result;
}

module.exports.find2=async (data)=> {
  let context;
  if ((typeof data['exec_params_in']==='object') && (['mssql','ora'].indexOf(dbConfig.dbtype)>-1)) {
    context={exeqsql:data.exeqsql};  
    common.setParamsForSQL(data.exec_params_in,context);
  }
  else if ((typeof data['exec_params_in']==='object') && (['mysql','pg'].indexOf(dbConfig.dbtype)>-1) && (Array.isArray(data.execsql))) {
    context={execsql:[]};
    for (const sql of data.execsql) {
      const contextOne={sql};
      common.setParamsForSQL(data['exec_params_in'],contextOne);
      context.execsql.push(contextOne);  
    }     
  }
  const result = await database.doubleExecute(context);

  return result;
}
