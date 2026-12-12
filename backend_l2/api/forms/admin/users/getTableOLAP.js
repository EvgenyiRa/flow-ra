'use strict';
const common = require('../../../../services/common.js'),
      db = require('../../../../services/database.js'),
      tableOlap=require('../../../../forApi/getOlap.js'),
      xss = require('xss');

//максимальная длина строки поиска (ФИО/логин/email)
const searchMaxLength=100;

module.exports = async (dataIn,keyAuth) => {
  //console.log('keyAuth',keyAuth);
  const result={};
  if (typeof dataIn==='object') {
    try {
      let user=await common.getUserRedis(keyAuth);
      if (user!==false) {        
        user=JSON.parse(user.json);
        //console.log('user',user);
        if (!common.getCheckRight('Admin',user.rights)) {
          return result;
        }
        delete dataIn['sql_true'];//т.к. дальше конкатенация (так проще и красивей), то нельзя чтобы это ключ был, безопасность
        //фильтры: права (id) и поиск по части ФИО/логина/email (без учёта регистра, ФИО: ё=е); значения - только параметрами
        const paramsIn=((typeof dataIn.params_val==='object') && (dataIn.params_val!==null))?dataIn.params_val:{},
              params={};
        let sqlWhere='WHERE U.status!=6\n';//статус не равно удален
        const searchFlds=[
          {key:'fio',col:`REPLACE(LOWER(U.FIO),'ё','е')`},
          {key:'login',col:'LOWER(U.LOGIN)'},
          {key:'email',col:'LOWER(U.EMAIL)'}
        ];
        for (const el of searchFlds) {
          if (typeof paramsIn[el.key]==='string') {
            let value=paramsIn[el.key].trim().slice(0,searchMaxLength).toLowerCase();
            if (el.key==='fio') {
              value=value.replace(/ё/g,'е');
            }
            if (value!=='') {
              //спецсимволы LIKE - как обычные символы
              params[el.key]='%'+value.replace(/[\\%_]/g,'\\$&')+'%';
              sqlWhere+=`AND ${el.col} LIKE :${el.key} ESCAPE '\\'\n`;
            }
          }
        }
        const rights=(Array.isArray(paramsIn.rights))?paramsIn.rights.map(el=>+el).filter(el=>((Number.isInteger(el)) && (el>0))):[];
        if (rights.length>0) {
          params.rights=rights;
          sqlWhere+=`AND R.RIGHTS_ID IN (:rights)\n`;
        }
        const optionsXssPok = {
          whiteList: {
            input: ['type', 'class', 'value']
          },
          onTagAttr: (tag, name, value) => {
            if (tag === 'input' && name === 'type' && value !== 'hidden') {
              return '';  // удаляем атрибут, если type не равен hidden
            }
          }
        };
        const optionsXssStr = {
          whiteList: {
            input: ['type','value','class']
          },
          onTagAttr: (tag, name, value) => {
            if (tag === 'input' && name === 'type' && value !== 'hidden') {
              return '';  // удаляем атрибут, если type не равен hidden
            }
          }
        };
        const optionsXssVal = {
          whiteList: {
            input: ['type', 'class', 'checked']
          },
          onTagAttr: (tag, name, value) => {
            if (tag === 'input' && name === 'type' && value !== 'checkbox') {
              return '';  // удаляем атрибут, если type не равен checkbox
            }
          }
        };
        //экранирование HTML-спецсимволов в значениях из БД до склейки со служебными <input type="hidden">
        const sqlEscHtml=(expr)=>`replace(replace(replace(replace(replace(${expr},'&','&amp;'),'<','&lt;'),'>','&gt;'),'"','&quot;'),'''','&#39;')`;
        const OlapObj={
          sql_true: `SELECT ${sqlEscHtml('U.FIO')}${db.getConcat()}
                            '<input type="hidden" value="'${db.getConcat()}CAST(U.USER_ID AS VARCHAR)${db.getConcat()}'" class="userId">
                             <input type="hidden" value="'${db.getConcat()}CAST(U.STATUS AS VARCHAR)${db.getConcat()}'" class="status">
                             <input type="hidden" value="'${db.getConcat()}coalesce(TO_CHAR(U.birthday,'YYYY-MM-DD'),'')${db.getConcat()}'" class="birthday">
                             <input type="hidden" value="'${db.getConcat()}coalesce(CAST(U.SEX AS VARCHAR),'-1')${db.getConcat()}'" class="sex">'  FIO,
                            U.LOGIN,
                            U.EMAIL,
                            U.PHONE,
                            ${sqlEscHtml('R.NAME')}${db.getConcat()}
                            '<input type="hidden" class="right_id" value="'${db.getConcat()}CAST(R.RIGHTS_ID AS VARCHAR)${db.getConcat()}'">`+
                             `<input type="hidden" class="right_sysname" value="'${db.getConcat()}${sqlEscHtml('R.SYSNAME')}${db.getConcat()}'">' RIGHTS_NAME,
                            '<input type="checkbox" class="usr_right_value" checked>' VALUE
                    FROM REP_RIGHTS R
                    JOIN REP_USERS_RIGHTS UR
                    ON R.RIGHTS_ID=UR.RIGHT_ID
                    JOIN REP_USERS U
                    ON UR.USER_ID=U.USER_ID
                    ${sqlWhere}
                    UNION ALL
                    SELECT *
                    FROM (SELECT ${sqlEscHtml('U.FIO')}${db.getConcat()}
                            '<input type="hidden" value="'${db.getConcat()}CAST(U.USER_ID AS VARCHAR)${db.getConcat()}'" class="userId">
                             <input type="hidden" value="'${db.getConcat()}CAST(U.STATUS AS VARCHAR)${db.getConcat()}'" class="status">
                             <input type="hidden" value="'${db.getConcat()}coalesce(TO_CHAR(U.birthday,'YYYY-MM-DD'),'')${db.getConcat()}'" class="birthday">
                             <input type="hidden" value="'${db.getConcat()}coalesce(CAST(U.SEX AS VARCHAR),'-1')${db.getConcat()}'" class="sex">'  FIO,
                            U.LOGIN,
                            U.EMAIL,
                            U.PHONE,
                            ${sqlEscHtml('R.NAME')}${db.getConcat()}
                            '<input type="hidden" class="right_id" value="'${db.getConcat()}CAST(R.RIGHTS_ID AS VARCHAR)${db.getConcat()}'">`+
                             `<input type="hidden" class="right_sysname" value="'${db.getConcat()}${sqlEscHtml('R.SYSNAME')}${db.getConcat()}'">' RIGHTS_NAME,
                            '<input type="checkbox" class="usr_right_value">' VALUE
                    FROM REP_USERS U
                    LEFT JOIN REP_RIGHTS R
                    ON 1=1
                    AND NOT EXISTS(SELECT 1
                                    FROM REP_USERS_RIGHTS UR
                                    WHERE UR.USER_ID=U.USER_ID
                                      AND UR.RIGHT_ID=R.RIGHTS_ID
                                  )
                    ${sqlWhere}
                    ) T
                    WHERE T.RIGHTS_NAME!='<input type="hidden" value="">'`,
          tab_pok: [{"SYSNAME":"RIGHTS_NAME","NAME":"olap.colRight","XSS_OPTIONS":optionsXssPok}],
          tab_pol: [],
          tab_str: [{"SYSNAME":"LOGIN","NAME":"olap.colLogin"},
                      {"SYSNAME":"FIO","NAME":"olap.colFio","XSS_OPTIONS":optionsXssStr},
                      {"SYSNAME":"EMAIL","NAME":"Email"},
                      {"SYSNAME":"PHONE","NAME":"olap.colPhone"}
                    ],
          tab_val: [{"SYSNAME":"VALUE","NAME":"olap.colValue","AGGR":"MAX","XSS_OPTIONS":optionsXssVal}]
        }
        //от клиента - только служебные поля таблицы и раскладка полей (перетаскивание между строками/столбцами/значениями).
        //Сами поля - из OlapObj: SYSNAME/NAME подставляются в SQL, XSS_OPTIONS (с функциями) теряются в JSON клиента
        const tabKeys=['tab_pok','tab_pol','tab_str','tab_val'],
              aggrValid=new Set(['MAX','MIN','SUM','AVG','COUNT']),
              fieldsDef={};
        for (const key of tabKeys) {
          for (const el of OlapObj[key]) {
            fieldsDef[el.SYSNAME]=el;
          }
        }
        const dataSafe={params_val:params};
        //page/page_size/sort_str (постраничная подгрузка TableOLAP) проверяет getOlap
        for (const key of ['tab_id','tabname','countall','dopAction','page','page_size','sort_str']) {
          if (dataIn[key]!==undefined) {
            dataSafe[key]=dataIn[key];
          }
        }
        if (tabKeys.every(key=>Array.isArray(dataIn[key]))) {
          const used=new Set();
          for (const key of tabKeys) {
            dataSafe[key]=[];
            for (const el of dataIn[key]) {
              const def=fieldsDef[el?.SYSNAME];
              if ((!def) || (used.has(def.SYSNAME))) {
                return {err:'srv.badTableStruct'};
              }
              used.add(def.SYSNAME);
              const field={...def};
              if (key==='tab_val') {
                field.AGGR=(aggrValid.has(el.AGGR))?el.AGGR:(def.AGGR || 'MAX');
              }
              dataSafe[key].push(field);
            }
          }
        }
        const resTO=await tableOlap({...OlapObj,...dataSafe});
        return resTO;
      }
    } catch (err) {
      console.log('err forms.admin.getTableOLAP',err);
    }
  }
  return result;
};
