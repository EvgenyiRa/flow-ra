    const xss = require("xss"),
            configs=require('../configs/configs.js'),
            common = require('../services/common.js'),
            database = require('../services/database.js'),
            dbConfig = configs.database,
            prefixDB= process.env.OLAP_PREFIX || "OLAP_",
            randomBytes=require('crypto').randomBytes, 
            {msg}=require('./i18n.js'),
            { performance } = require('perf_hooks');
    let $dbt='ora',
        oracledb,sql;
    if (!!dbConfig.dbtype) {
        $dbt=dbConfig.dbtype;
    }
    if ($dbt==='ora') {
        oracledb = require('oracledb');
    }
    else if ($dbt==='mssql') {
        sql = require('mssql');
    }
    else if ($dbt==='pg') {
        sql = require('pg');                      
    }

    function secondstotime(time01,time00) {
        var secs=(time01-time00)/1000,
            t = new Date(1970,0,1);
        t.setSeconds(secs);
        var s = t.toTimeString().substr(0,8);
        if(secs > 86399)
            s = Math.floor((t - Date.parse("1/1/70")) / 3600000) + s.substr(2);
        s+=':'+String((time01-time00) % 1000);
        return s;
    }

    //агрегаты, которые предлагает TableOLAP; имя поля (SYSNAME) - имя столбца в SQL
    const olapAggr=new Set(['MAX','MIN','SUM','AVG','COUNT']),
          reOlapSysname=/^[A-Za-z0-9_]{1,63}$/,
          //ограничения постраничной подгрузки (TableOLAP obj.pageSize; размер больше страницы - перезагрузка с сохранением позиции)
          olapPageSizeMax=10000,
          olapPageMax=1000000;
    //проверка того, что попадает в текст SQL: '' - всё допустимо, иначе текст ошибки.
    //tab_id - часть имени временной таблицы, SYSNAME - имена столбцов, NAME - строка в одинарных кавычках, AGGR - функция
    const checkOlapStruct=(data)=>{
        if ((typeof data!=='object') || (data===null)) {
            return 'srv.olapBadParams';
        }
        if (data.dopAction==='onlyDelete') {
            //только удаление временной таблицы по tabname (проверяется отдельно)
            return '';
        }
        if ((typeof data.tab_id!=='string') || (data.tab_id.length>20) || (!/^[A-Za-z0-9]+(_[A-Za-z0-9]+)*$/.test(data.tab_id))) {
            return 'srv.olapBadId';
        }
        for (const key of ['tab_str','tab_pok','tab_val','tab_pol']) {
            if (!Array.isArray(data[key])) {
                return msg('srv.olapBadStruct',{key});
            }
            for (const el of data[key]) {
                if ((typeof el!=='object') || (el===null) || (typeof el.SYSNAME!=='string') || (!reOlapSysname.test(el.SYSNAME))
                    || ((el.NAME!==undefined) && ((typeof el.NAME!=='string') || (/['\\]/.test(el.NAME))))
                    || ((key==='tab_val') && (!olapAggr.has(el.AGGR)))) {
                    return msg('srv.olapBadStruct',{key});
                }
            }
        }
        if ((typeof data.sql_true!=='string') || (data.sql_true.length===0)) {
            return 'srv.olapNoQuery';
        }
        return '';
    }

    async function post(data,optsIn) {
        const time00 = performance.now();

        //настройки коннекта
        let $conn,
            binds = {},
            opts = {};
        if ($dbt==='ora') {
            opts.outFormat = oracledb.OUT_FORMAT_OBJECT;
            opts.autoCommit = true;
            if (!!optsIn) {
                opts={...opts,...optsIn};
            }
        }
        const $mass=data;
        //tab_id, SYSNAME, NAME и AGGR подставляются в текст SQL - только безопасные значения (иначе SQL-инъекция)
        const errStruct=checkOlapStruct($mass);
        if (errStruct!=='') {
            return {err:errStruct};
        }
        //постраничная подгрузка (необязательно): page_size - уникальных строк (комбинаций полей tab_str) на странице, page - номер с 1,
        //sort_str {SYSNAME,DESC} - сортировка по полю строк. Числа и поле подставляются в текст SQL - только проверенные значения
        let pageSize=0,
            pageNum=1,
            sortStr;
        if ((data.page_size!==undefined) && (data.dopAction!=='onlyDelete')) {
            if ((!Number.isInteger(data.page_size)) || (data.page_size<1) || (data.page_size>olapPageSizeMax)
                || (!Number.isInteger(data.page)) || (data.page<1) || (data.page>olapPageMax)) {
                return {err:'srv.olapBadPage'};
            }
            pageSize=data.page_size;
            pageNum=data.page;
            if ((typeof data.sort_str==='object') && (data.sort_str!==null)
                && ($mass.tab_str.some(el=>el.SYSNAME===data.sort_str.SYSNAME))) {
                sortStr={SYSNAME:data.sort_str.SYSNAME,DESC:(data.sort_str.DESC===true)};
            }
        }
        let tab_temp,
            tabname,
            countall;
        const getTabTempName=()=>{
            return prefixDB+$mass['tab_id']+"_"+randomBytes(4).toString('hex');
        }
        if (typeof data['tabname']!=='string') {
            // timeMilli=String(performance.now()).split('.')[0];
            tab_temp=getTabTempName();
        }
        else {
            tab_temp=data['tabname'];
            tabname=data['tabname'];
            if (tabname.length<33) {
                const regex = /^[A-Za-z0-9]+(_[A-Za-z0-9]+)*$/;
                if (!regex.test(tabname)) {
                    return {err:msg('srv.olapBadTabnameChars',{name:tabname})};
                }
                //только временные таблицы OLAP (getTabTempName): иначе запросы шли бы к любой таблице БД (rep_users и т.п.)
                if (!tabname.startsWith(prefixDB)) {
                    return {err:msg('srv.olapBadTabname',{name:tabname})};
                }
            }
            else {
                return {err:msg('srv.olapBadTabnameLen',{name:tabname})};
            }
            countall=data['countall'];
        }
        let $data={};
        try {
            if ($dbt==='ora') {
                $conn = await oracledb.getConnection();
            }
            else if ($dbt==='mssql') {
                $conn = await database.getPoolPromise();
            }
            else if ($dbt==='pg') {
                $conn = await database.getPoolPromise().connect();
            }

            $data['tabname']=tab_temp;
            let dopAction='';
            if (data.hasOwnProperty('dopAction')) {
                dopAction=data.dopAction;
            }
            
            if (((dopAction==='preDelete') || (dopAction==='onlyDelete')) && (!!tabname)) {
                try {
                    let sqlDel;
                    if ($dbt=='mssql') {
                        const request=$conn.request();
                        request.input('tableName', sql.NVarChar(128), tabname);
                        sqlDel = `IF EXISTS (
                                        SELECT 1
                                        FROM INFORMATION_SCHEMA.TABLES
                                        WHERE TABLE_NAME = @tableName
                                    )
                                    BEGIN
                                        declare @sql nVARCHAR(256)=N'DROP TABLE '+@tableName;
                                        EXEC sp_executesql @sql;
                                    END`;
                        request.query(sqlDel);
                    }
                    else if ($dbt=='ora') {
                        sqlDel=`DECLARE
                                    v_exists NUMBER;
                                BEGIN
                                    SELECT COUNT(1)
                                    INTO v_exists
                                    FROM dba_objects
                                    WHERE object_name = :tabname
                                    AND object_type = 'TABLE';                                
                                    IF v_exists > 0 THEN
                                        EXECUTE IMMEDIATE 'DROP TABLE ' || :tabname;                                    
                                    END IF;
                                END;`
                        $conn.execute(sqlDel, {tabname:tabname.toUpperCase()}, opts);
                    }
                    else if ($dbt=='pg') {
                        sqlDel=`DO $$
                                DECLARE row_count numeric(5);
                                        tab_name character varying(64); 
                                BEGIN 
                                    tab_name:='${tabname}';
                                    DELETE FROM rep_tab_info
                                    WHERE name = tab_name;
                                    GET DIAGNOSTICS row_count = ROW_COUNT; 
                                    IF (row_count>0) THEN
                                        EXECUTE 'DROP TABLE IF EXISTS '||tab_name;
                                    END IF;                                 
                                END $$;`;
                        //console.log('sqlDel',sqlDel);
                        await $conn.query(sqlDel);
                    }
                } catch (err) {
                    console.error('getOlap err del oneTab',err);
                }
            }                    

            if (dopAction==='preDelete') {
                tab_temp=getTabTempName();
                tabname=undefined;
                countall=undefined;
                $data['tabname']=tab_temp;
            }

            if (dopAction==='onlyDelete') {
                return {res:'ok'};
            }
            
            //const result = await conn.execute(statement, binds, opts);

            const $tab_str= $mass['tab_str'],
                $tab_pok= $mass['tab_pok'],
                $tab_val= $mass['tab_val'],
                $tab_pol= $mass['tab_pol'],
                $params_val_true=$mass['params_val'];

            //создаем маппинг для xss-атрибутов, если такие заданы
            const xssMap={
                tab_str:{},
                tab_pok:{},
                tab_val:{}  
            }
            const setOneXssMap=($tab_in,nameTab)=>{
                for (const elOne of $tab_in) {
                    if (elOne.hasOwnProperty('XSS_OPTIONS')) {
                        xssMap[nameTab][elOne.SYSNAME]=elOne.XSS_OPTIONS;   
                    }    
                }
            }
            setOneXssMap($tab_str,'tab_str');
            setOneXssMap($tab_pok,'tab_pok');
            setOneXssMap($tab_val,'tab_val');   

            let $sql_true=$mass['sql_true'];

            let $tsql,
                $count_all,
                time01,
                columnsMap;
              

            if ($dbt==='mssql') {
                if (!!!tabname) {
                    //получаем сразу и данные и структуру
                    let result = $conn.request();
                    for (var prop in $params_val_true) {
                        result.input(prop,$params_val_true[prop]);
                    }
                    result=await result.query($sql_true);
                    $count_all=result.recordsets[0].length;

                    //объёмная вставка
                    if ($count_all>0) {
                        const table = new sql.Table(tab_temp);
                        table.create = true;
                        //делаем цикл по result.recordsets[0][0], а не по result.recordset.columns, чтобы был одинаковый порядок полей
                        //при формировании структуры для добавления и при вставке строк
                        for (let prop in result.recordsets[0][0]) {
                            const $m=result.recordset.columns[prop];
                            table.columns.add($m['name'],
                                                {type: $m.type,
                                                length: $m.length,
                                                scale: $m.scale,
                                                precision: $m.precision
                                                },
                                                { nullable: $m['nullable'] }
                                            );
                        }
                        result.recordsets[0].forEach(row => {
                        const rowIn=[];
                        for (let prop in row) {
                            rowIn.push(row[prop]);
                        }
                        table.rows.add.apply(table.rows,rowIn)
                        });
                        let resInsert = $conn.request();
                        resInsert = await resInsert.bulk(table);
                    }
                    }
                else {
                    time01 = performance.now();
                    $count_all=countall;
                }
            }
            else if ($dbt=='ora') {
                //$tsql="CREATE GLOBAL TEMPORARY TABLE "+tab_temp+" (";
                if (!!!tabname) {
                    $tsql="CREATE TABLE "+tab_temp+" (";
                    const $ncols=await $conn.getStatementInfo($sql_true);
                    //$data['$ncols']=$ncols;
                    const $mass_ns=['TIMESTAMP','DATE','CLOB','LONG','BLOB','LONG RAW','RAW','XMLTYPE','UROWID'];
                    $ncols.metaData.forEach((item, i) => {
                        let $fieldMetadata={};
                        $fieldMetadata['NAME']=item.name;
                        $fieldMetadata['Type']=item.dbTypeName;
                        $fieldMetadata['Precision']=(!!item.precision)?item.precision:0;
                        $fieldMetadata['Scale']=(!!item.scale)?item.scale:0;
                        $fieldMetadata['Size']=(!!item.byteSize)?item.byteSize:0;
                        $tsql+='"'+$fieldMetadata['NAME']+'" '+$fieldMetadata['Type'];
                        if ((($fieldMetadata['Size']>0) || ($fieldMetadata['Precision']>0))
                            & ($mass_ns.indexOf($fieldMetadata['Type'])===-1)) {
                            $tsql+='(';
                            if ($fieldMetadata['Size']>0) {
                                $tsql+=$fieldMetadata['Size'];
                            }
                            else if ($fieldMetadata['Precision']>0) {
                                $tsql+=$fieldMetadata['Precision'];
                            }
                            if ($fieldMetadata['Scale']>0) {
                                $tsql+=','+$fieldMetadata['Scale'];
                            }
                            $tsql+='),'+"\r\n";
                        }
                        else {
                            $tsql+=','+"\r\n";
                        }
                    });


                    $tsql=$tsql.slice(0, -3);
                    //$tsql+=") ON COMMIT PRESERVE ROWS";
                    $tsql+=")";
                    $data['sql_create_tab']=$tsql;
                    await $conn.execute($tsql, {}, opts);

                    $tsql="INSERT INTO "+tab_temp+" "+$sql_true;
                    binds=$params_val_true;
                    const resultInsert=await $conn.execute($tsql, binds, opts);
                    time01 = performance.now();
                    $data['timeCreateInsert']=secondstotime(time01,time00);
                    $count_all=resultInsert.rowsAffected;
                }
                else {
                    time01 = performance.now();
                    $count_all=countall;
                }
            }
            else if ($dbt=='pg') {
                //$tsql="CREATE GLOBAL TEMPORARY TABLE "+tab_temp+" (";
                const dataTypes=database.getDataTypesPg();
                if (!!!tabname) {
                    //pg не сохраняет инфу о дате создания таблицы, исправляем это, чтобы чистить БД корректно
                    await $conn.query(`INSERT INTO rep_tab_info VALUES ($1,NOW())`,[tab_temp]);
                    const sqlObj={sql:$sql_true}
                    common.setParamsForSQL($params_val_true,sqlObj);
                    $sql_true=sqlObj.sql;
                    /*console.log('sqlObj.sql',sqlObj.sql);
                    console.log('sqlObj.params',sqlObj.params);*/
                    const res = await $conn.query(`${$sql_true} LIMIT 0`, sqlObj.params);
                    const columns = res.fields;

                    let createTableQuery = `CREATE TABLE ${tab_temp} (\n`;
                    columnsMap={};                        
                    columns.forEach((column, i) => {
                        let dataType = dataTypes[column.dataTypeID];
                        if (column.dataTypeSize > 0 && ['char', 'varchar'].indexOf(dataType)>-1) {
                            dataType+= `(${column.dataTypeSize})`;
                        }
                        const colName=column.name.toUpperCase();
                        columnsMap[colName]={
                            type:dataType,
                            string:['char', 'varchar', 'text', 'bpchar'].indexOf(dataType)>-1
                        };
                        createTableQuery += `${database.getQuotes(colName)} ${dataType}${i < columns.length - 1 ? ',' : ''}\n`;
                    });
                    createTableQuery += ');';
                    $data['sql_create_tab']=createTableQuery;
                
                    // Create the new table
                    await $conn.query(createTableQuery);

                    // Insert data from the existing table into the new table
                    //console.log('$sql_true',$sql_true);
                    const insertQuery = `INSERT INTO ${tab_temp} ${$sql_true}`;
                    const resultInsert=await $conn.query(insertQuery,sqlObj.params);
                    time01 = performance.now();
                    $data['timeCreateInsert']=secondstotime(time01,time00);
                    $count_all=resultInsert.rowCount;
                }
                else {                    
                    const sqlMap=`SELECT * FROM ${tabname} LIMIT 0`,
                          res = await $conn.query(sqlMap);
                    const columns = res.fields;
                    columnsMap={};                        
                    columns.forEach((column, i) => {
                        let dataType = dataTypes[column.dataTypeID];
                        if (column.dataTypeSize > 0 && ['char', 'varchar'].indexOf(dataType)>-1) {
                            dataType+= `(${column.dataTypeSize})`;
                        }
                        const colName=column.name.toUpperCase();
                        columnsMap[colName]={
                            type:dataType,
                            string:['char', 'varchar', 'text', 'bpchar'].indexOf(dataType)>-1
                        };
                    });
                    time01 = performance.now();
                    $count_all=countall;
                }
            }

            //test
            $data['countall']=$count_all;
            $data['$tab_pok']=$tab_pok;

            //всего строк таблицы (уникальных комбинаций tab_str) и построено строк в ответе
            let rowsTotal=0,
                rowsPage=0;
            //следующие страницы: в ответе только строки данных (шапка уже есть у клиента)
            const onlyRows=((pageSize>0) && (pageNum>1));
            if ($count_all===0) {
                $data['tab_html']=(onlyRows)?'<tbody></tbody>':'<tbody><tr><td>olap.emptySet</td></tr></tbody>';
                $data['pr_null']=777;
                $data['pr_null_text']='srv.olapNothingFound';
            }
            else {
                let $rows_unic_pok=[],
                    $tab_pok_cool=[];

                if ($tab_pok.length>0) {
                    //необходимо для красивого построения (считаем кол-во уникальных показателей по каждому с их упорядочиванием)
                    let $sql_unic_pok_cool="";
                    if ($dbt=='mssql') {
                        $sql_unic_pok_cool+="SET NOCOUNT ON;SET DATEFORMAT YMD;";
                    }
                    $sql_unic_pok_cool+="SELECT * FROM "
                                    +"("+
                                    "   SELECT COUNT(DISTINCT "+database.getQuotes($tab_pok[0]['SYSNAME'])+`) ${database.getQuotes('COUNT')}, '`+$tab_pok[0]['SYSNAME']+`' ${database.getQuotes('SYSNAME')},'`+$tab_pok[0]['NAME']+`' ${database.getQuotes('NAME')}`
                                        +"   FROM "+tab_temp;
                    for (var $i = 1; $i < $tab_pok.length; $i++) {
                        $sql_unic_pok_cool+=" UNION"
                                        +`  SELECT COUNT(DISTINCT ${database.getQuotes($tab_pok[$i]['SYSNAME'])}) ${database.getQuotes('COUNT')}, '`+$tab_pok[$i]['SYSNAME']+`' ${database.getQuotes('SYSNAME')},'`+$tab_pok[$i]['NAME']+`' ${database.getQuotes('NAME')}`
                                        +"  FROM "+tab_temp;
                    }
                    $sql_unic_pok_cool+=  ") T"
                                        +" ORDER BY 1";
                    $data['$tab_pok']=$tab_pok;
                    $data['$sql_unic_pok_cool']=$sql_unic_pok_cool;

                    if ($dbt=='mssql') {
                        let $tab_pok_cool_result = $conn.request();
                        $tab_pok_cool_result=await $tab_pok_cool_result.query($sql_unic_pok_cool);
                        $tab_pok_cool=$tab_pok_cool_result.recordsets[0];
                    }
                    else if ($dbt=='ora') {
                        const $tab_pok_cool_result = await $conn.execute($sql_unic_pok_cool, {}, opts);
                        $tab_pok_cool=$tab_pok_cool_result.rows;
                    }
                    else if ($dbt=='pg') {
                        const $tab_pok_cool_result = await $conn.query($sql_unic_pok_cool);
                        $tab_pok_cool=$tab_pok_cool_result.rows;
                    }

                    $data['tab_pok_cool']= $tab_pok_cool;

                    let $sql_unic_pok="SELECT * FROM (";
                    $sql_unic_pok+="SELECT DISTINCT "+database.getQuotes($tab_pok_cool[0]['SYSNAME'])+" FROM "+tab_temp;
                    $sql_unic_pok+=") T_"+$tab_pok_cool[0]['SYSNAME'];
                    for (var $i = 1; $i < $tab_pok_cool.length; $i++) {
                        $sql_unic_pok+=" JOIN (SELECT DISTINCT "+database.getQuotes($tab_pok_cool[$i]['SYSNAME'])+` FROM ${tab_temp}) ${database.getQuotes(`T_${$tab_pok_cool[$i]['SYSNAME']}`)} ON 1=1`;
                    }
                    $sql_unic_pok+=" ORDER BY ";
                    $tab_pok_cool.forEach((item) => {
                        $sql_unic_pok+=database.getQuotes(item['SYSNAME'])+",";
                    });

                    $sql_unic_pok=$sql_unic_pok.slice(0, -1);
                    $data['sql_unic_pok']=$sql_unic_pok;
                    if ($dbt=='mssql') {
                        let $rows_unic_pok_result = $conn.request();
                        $rows_unic_pok_result=await $rows_unic_pok_result.query($sql_unic_pok);
                        $rows_unic_pok=$rows_unic_pok_result.recordsets[0];
                    }
                    else if ($dbt=='ora') {
                        const $rows_unic_pok_result = await $conn.execute($sql_unic_pok, {}, opts);
                        $rows_unic_pok=$rows_unic_pok_result.rows;
                    }
                    else if ($dbt=='pg') {
                        const $rows_unic_pok_result = await $conn.query($sql_unic_pok);
                        $rows_unic_pok=$rows_unic_pok_result.rows;
                    }

                    $data['rows_unic_pok']= $rows_unic_pok;
                }

                //имя столбца в SQL для текущей СУБД
                const qc=(name)=>(($dbt=='mssql')?'['+name+']':'"'+name+'"'),
                      strColsSql=$tab_str.map(($m)=>qc($m['SYSNAME'])).join(',');
                //всего уникальных строк таблицы (комбинаций полей tab_str), без учёта страниц
                let $sql_unic_str=(($dbt=='mssql')?"SET NOCOUNT ON;SET DATEFORMAT YMD;":"")
                                  +`SELECT COUNT(*) ${database.getQuotes('CNT')} FROM (SELECT DISTINCT ${strColsSql} FROM ${tab_temp}) T`,
                    $rows_unic_str=[];
                $data['sql_unic_str']=$sql_unic_str;
                if ($dbt=='mssql') {
                    let $rows_unic_str_result = $conn.request();
                    $rows_unic_str_result=await $rows_unic_str_result.query($sql_unic_str);
                    $rows_unic_str=$rows_unic_str_result.recordsets[0];
                }
                else if ($dbt=='ora') {
                    const $rows_unic_str_result = await $conn.execute($sql_unic_str, {}, opts);
                    $rows_unic_str=$rows_unic_str_result.rows;
                }
                else if ($dbt=='pg') {
                    const $rows_unic_str_result = await $conn.query($sql_unic_str);
                    $rows_unic_str=$rows_unic_str_result.rows;
                }
                rowsTotal=(($rows_unic_str.length>0)?(+Object.values($rows_unic_str[0])[0]):0) || 0;
                $data['rowCount_unic_str']=rowsTotal;

                //порядок строк: поле сортировки (если задано) первым, затем остальные поля строк - комбинации tab_str идут подряд
                const strOrder=[];
                if (!!sortStr) {
                    strOrder.push(qc(sortStr.SYSNAME)+((sortStr.DESC)?' DESC':''));
                }
                $tab_str.forEach(($m) => {
                    if ((!sortStr) || ($m['SYSNAME']!==sortStr.SYSNAME)) {
                        strOrder.push(qc($m['SYSNAME']));
                    }
                });
                //страница: только строки с комбинациями tab_str из нужного диапазона (NULL считаем равным NULL).
                //OFFSET ... FETCH - pg, ora 12c+, mssql 2012+
                let fromSqlVal=tab_temp;
                if (pageSize>0) {
                    const pageSql=`SELECT DISTINCT ${strColsSql} FROM ${tab_temp} ORDER BY ${strOrder.join(',')}`
                                  +` OFFSET ${(pageNum-1)*pageSize} ROWS FETCH NEXT ${pageSize} ROWS ONLY`,
                          eqSql=$tab_str.map(($m)=>{
                            const c=qc($m['SYSNAME']);
                            return `(TT_OLAP.${c}=PG_OLAP.${c} OR (TT_OLAP.${c} IS NULL AND PG_OLAP.${c} IS NULL))`;
                          }).join(' AND ');
                    fromSqlVal=`${tab_temp} TT_OLAP WHERE EXISTS (SELECT 1 FROM (${pageSql}) PG_OLAP WHERE ${eqSql})`;
                }

                let $sql_unic_val="";
                if ($dbt=='mssql') {
                    $sql_unic_val+="SET NOCOUNT ON;SET DATEFORMAT YMD;";
                }
                $sql_unic_val+="WITH TAB AS (SELECT ";
                $tab_str.forEach(($m) => {
                    if ($dbt=='mssql') {
                        $sql_unic_val+="["+$m['SYSNAME']+"],";
                    }
                    else if (($dbt=='ora') || ($dbt=='pg')) {
                        $sql_unic_val+="\""+$m['SYSNAME']+"\",";
                    }
                });

                if ($tab_pok.length>0) {
                    $tab_pok_cool.forEach(($m) => {
                        if ($dbt=='mssql') {
                            $sql_unic_val+="["+$m['SYSNAME']+"],";
                        }
                        else if (($dbt=='ora') || ($dbt=='pg')) {
                            $sql_unic_val+="\""+$m['SYSNAME']+"\",";
                        }
                    });
                }

                if ($dbt=='mssql') {
                    $tab_val.forEach(($m) => {
                        $sql_unic_val+='ISNULL('+$m['AGGR']+'(ISNULL(['+$m['SYSNAME']+"],0)),0) ["+$m['SYSNAME']+"],";
                    });
                }
                else if ($dbt=='ora') {
                    $tab_val.forEach(($m) => {
                        $sql_unic_val+='NVL('+$m['AGGR']+'(nvl("'+$m['SYSNAME']+'",0)),0) "'+$m['SYSNAME']+'",';
                    });
                }
                else if ($dbt=='pg') {
                    $tab_val.forEach(($m) => {
                        const nol=(columnsMap[$m['SYSNAME']].string)?`'0'`:'0';            
                        $sql_unic_val+='COALESCE('+$m['AGGR']+'(COALESCE("'+$m['SYSNAME']+`",${nol})),${nol}) "`+$m['SYSNAME']+'",';
                    });
                }
                $sql_unic_val=$sql_unic_val.slice(0, -1);
                $sql_unic_val+=" FROM "+fromSqlVal+" GROUP BY ";
                if ($dbt=='mssql') {
                    $tab_str.forEach(($m) => {
                        $sql_unic_val+="["+$m['SYSNAME']+"],";
                    })
                }
                else if (($dbt=='ora') || ($dbt=='pg')) {
                    $tab_str.forEach(($m) => {
                        $sql_unic_val+="\""+$m['SYSNAME']+"\",";
                    })
                }
                if ($tab_pok_cool.length>0) {
                    if ($dbt=='mssql') {
                        $tab_pok_cool.forEach(($m) => {
                            $sql_unic_val+="["+$m['SYSNAME']+"],";
                        });
                    }
                    else if (($dbt=='ora') || ($dbt=='pg')) {
                        $tab_pok_cool.forEach(($m) => {
                            $sql_unic_val+="\""+$m['SYSNAME']+"\",";
                        });
                    }
                }
                $sql_unic_val=$sql_unic_val.slice(0, -1);
                $sql_unic_val+=" ) ";
                if (($dbt=='ora') || ($dbt=='pg')) {
                    $sql_unic_val+="SELECT * FROM (";
                }
                $sql_unic_val+="SELECT ";
                $tab_str.forEach(($m) => {
                    $sql_unic_val+=`0 ${database.getQuotes(`${$m['SYSNAME']}_GRPNG_`)},`;
                });
                if ($tab_pok_cool.length>0) {
                    $tab_pok_cool.forEach(($m) => {
                        $sql_unic_val+=`0 ${database.getQuotes(`${$m['SYSNAME']}_GRPNG_`)},`;
                    });
                }
                $sql_unic_val+="TAB.* FROM TAB";
                if ($dbt=='mssql') {
                    $sql_unic_val+=" ORDER BY ";
                }
                else if (($dbt=='ora') || ($dbt=='pg')) {
                    $sql_unic_val+=") T ORDER BY ";
                }

                $sql_unic_val+=strOrder.join(',')+',';
                if ($dbt=='mssql') {
                    if ($tab_pok.length>0) {
                        $tab_pok_cool.forEach(($m) => {
                            $sql_unic_val+="["+$m['SYSNAME']+"],";
                        });
                    }
                }
                else if (($dbt=='ora') || ($dbt=='pg')) {
                    if ($tab_pok.length>0) {
                        $tab_pok_cool.forEach(($m) => {
                            $sql_unic_val+="\""+$m['SYSNAME']+"\",";
                        });
                    }
                }

                if ($dbt=='mssql') {
                    $tab_val.forEach(($m) => {
                        $sql_unic_val+="["+$m['SYSNAME']+"],";
                    });
                }
                else if (($dbt=='ora') || ($dbt=='pg')) {
                    $tab_val.forEach(($m) => {
                        $sql_unic_val+="\""+$m['SYSNAME']+"\",";
                    });
                }
                $sql_unic_val=$sql_unic_val.slice(0, -1);
                $data['sql_unic_val']=$sql_unic_val;

                let $rows_unic_val,
                    $rowCount_unic_val;
                if ($dbt=='mssql') {
                    let $rows_unic_val_result = $conn.request();
                    $rows_unic_val_result=await $rows_unic_val_result.query($sql_unic_val);
                    $rows_unic_val=$rows_unic_val_result.recordsets[0];
                }
                else if ($dbt=='ora') {
                    const $rows_unic_val_result = await $conn.execute($sql_unic_val, {}, opts);
                    $rows_unic_val=$rows_unic_val_result.rows;
                }
                else if ($dbt=='pg') {
                    const $rows_unic_val_result = await $conn.query($sql_unic_val);
                    $rows_unic_val=$rows_unic_val_result.rows;
                }
                $rowCount_unic_val=$rows_unic_val.length;
                $data['$rows_unic_val']=$rows_unic_val;
                $data['$rowCount_unic_val']=$rowCount_unic_val;

                //Построение таблицы
                $data['tab_html']='<tbody>';
                let $rows_unic_pok_one,
                    $max_count_pok=1;
                if ($tab_pok.length>0) {
                    //верхняя часть таблицы (шапка с показателями)
                    //считаем максимальное количество комбинаций показателей*(кол-во значений показателей)
                    for (var i = 0; i < $tab_pok_cool.length; i++) {
                        //если равняется нулю, то ничего не строим, неправильная структура
                        if (+$tab_pok_cool[i]['COUNT']!==0) {
                            $max_count_pok*=$tab_pok_cool[i]['COUNT'];
                        }
                        else {
                            $data['pr_null']=778;
                            $data['pr_null_text']=msg('srv.olapPokEmpty',{name:$tab_pok_cool[i]['SYSNAME']});
                            break;
                        }
                    }
                    $max_count_pok*=$tab_val.length;
                    $data['tab_html']+='<tr class="tr_pok null">';
                    $data['tab_html']+='    <td colspan="'+$tab_str.length+'" class="null" rowspan="'+($tab_pok.length*2+1)+'"></td>';
                    $data['tab_html']+='</tr>';
                    for (var $key_tpc = 0; $key_tpc < $tab_pok_cool.length; $key_tpc++) {
                        let $val_tpc=$tab_pok_cool[$key_tpc];
                        $data['tab_html']+='<tr class="tr_pok" id="'+$val_tpc['SYSNAME']+'">';
                        let valueL=$val_tpc['NAME'];
                        if (valueL===null) {
                            valueL='';
                        }
                        $data['tab_html']+='    <td class="td_pok_name" id="'+$val_tpc['SYSNAME']+'" colspan="'+$max_count_pok+'" draggable="true">'+valueL+'</td>';
                        $data['tab_html']+='</tr>';
                        $data['tab_html']+='<tr class="tr_pok" id="'+$val_tpc['SYSNAME']+'">';
                        let $max_count_pok_one=1;
                        for (var $i = ($key_tpc+1); $i < $tab_pok_cool.length; $i++) {
                            $max_count_pok_one*=$tab_pok_cool[$i]['COUNT'];
                        }
                        $max_count_pok_one*=$tab_val.length;
                        let $max_count_pok_one_before=1;
                        for (var $i = 0; $i <= ($key_tpc-1); $i++) {
                            $max_count_pok_one_before*=$tab_pok_cool[$i]['COUNT'];
                        }

                        $sql_unic_pok_cool_one="";
                        if ($dbt=='mssql') {
                            $sql_unic_pok_cool_one+="SET NOCOUNT ON;SET DATEFORMAT YMD;";
                        }
                        $sql_unic_pok_cool_one+="SELECT DISTINCT "+database.getQuotes($val_tpc['SYSNAME'])+
                                                " FROM "+tab_temp+
                                            " ORDER BY 1";
                        if ($dbt=='mssql') {
                            let $rows_unic_pok_one_result = $conn.request();
                            $rows_unic_pok_one_result=await $rows_unic_pok_one_result.query($sql_unic_pok_cool_one);
                            $rows_unic_pok_one=$rows_unic_pok_one_result.recordsets[0];
                        }
                        else if ($dbt=='ora') {
                            const $rows_unic_pok_one_result = await $conn.execute($sql_unic_pok_cool_one, {}, opts);
                            $rows_unic_pok_one=$rows_unic_pok_one_result.rows;
                        }
                        else if ($dbt=='pg') {
                            const $rows_unic_pok_one_result = await $conn.query($sql_unic_pok_cool_one);
                            $rows_unic_pok_one=$rows_unic_pok_one_result.rows;
                        }
                        $data['$rows_unic_pok_one']=$rows_unic_pok_one;

                        /*const html_xss = xss('<script>alert("xss");</script>');
                        console.log('html_xss',html_xss);*/
                        for (var $i = 1; $i <= $max_count_pok_one_before; $i++) {
                            $rows_unic_pok_one.forEach(($mpok_ruo) => {
                                let valueL=$mpok_ruo[$val_tpc['SYSNAME']];
                                if (valueL===null) {
                                    valueL='';
                                }
                                else {
                                    if (typeof valueL==='number') {
                                        valueL=String(valueL);    
                                    }
                                    valueL=(typeof xssMap.tab_pok[$val_tpc['SYSNAME']]!==undefined)? xss(valueL,xssMap.tab_pok[$val_tpc['SYSNAME']]):xss(valueL);   
                                }
                                $data['tab_html']+='<td class="td_pok" id="'+$val_tpc['SYSNAME']+'" colspan="'+$max_count_pok_one+'">'+valueL+'</td>';
                            });
                        }

                        $data['tab_html']+='</tr>';
                    }
                }

                //заголовки строк и значений показателей
                $data['tab_html']+='<tr class="tr_name_col">';
                $tab_str.forEach(($mstr) => {
                    let valueL=$mstr['NAME'];
                    if (valueL===null) {
                        valueL='';
                    }
                    $data['tab_html']+='<td class="td_str_name" id="'+$mstr['SYSNAME']+'" draggable="true">'
                                            +'<span><a class="tab_sort_up" id="'+$mstr['SYSNAME']+'" title="olap.sortAsc">'
                                                + '<img src="/img/sort_up.png" style="width:7px;height:13px !important;">'
                                            + '</a></span>'
                                            +valueL
                                            +'<a class="tab_sort_unup" id="'+$mstr['SYSNAME']+'" title="olap.sortDesc">'
                                                + '<img src="/img/sort_unup.png" style="width:7px;height:13px !important;">'
                                            + '</a>  '
                                        +'</td>';
                });

                if ($tab_pok.length>0) {
                    for (var $i = 1; $i <= ($max_count_pok/$tab_val.length); $i++) {
                        $tab_val.forEach(($mval) => {
                            let valueL=$mval['NAME'];
                            if (valueL===null) {
                                valueL='';
                            }
                            $data['tab_html']+='<td class="td_val_name" id="'+$mval['SYSNAME']+'" draggable="true">'
                                                +'<a class="tab_sort_up" id="'+$mval['SYSNAME']+'" title="olap.sortAsc">'
                                                    + '<img src="/img/sort_up.png" style="width:7px;height:13px !important;">'
                                                + '</a>'
                                                +valueL
                                                +'<a class="tab_sort_unup" id="'+$mval['SYSNAME']+'" title="olap.sortDesc">'
                                                    + '<img src="/img/sort_unup.png" style="width:7px;height:13px !important;">'
                                                + '</a>  '
                                            +'</td>';
                        });
                    }
                }
                else {
                    $tab_val.forEach(($mval) => {
                        let valueL=$mval['NAME'];
                        if (valueL===null) {
                            valueL='';
                        }
                        $data['tab_html']+='<td class="td_val_name" id="'+$mval['SYSNAME']+'" draggable="true">'
                                                +'<a class="tab_sort_up" id="'+$mval['SYSNAME']+'" title="olap.sortAsc">'
                                                    + '<img src="/img/sort_up.png" style="width:7px;height:13px !important;">'
                                                + '</a>'
                                                +valueL
                                                +'<a class="tab_sort_unup" id="'+$mval['SYSNAME']+'" title="olap.sortDesc">'
                                                    + '<img src="/img/sort_unup.png" style="width:7px;height:13px !important;">'
                                                + '</a>  '
                                            +'</td>';
                    });
                }
                //$data['tab_html']+='</tr><tr>';
                //заполнение таблицы
                $data['$rowCount_unic_val']=$rowCount_unic_val;

                function create_table_one_str($data_rows_unic_val,$i_f) {
                    let $data_f=[];
                    $data_f['tab_html']='';
                    $data_f['$rows_unic_val']=$data_rows_unic_val;
                    //ПРОВЕРЯЕМ НА НАЛИЧИЕ ИТОГОВ
                    let $pr_itg=false;
                    if (!!$mass['tab_str_itog_order']) {
                        for (var i = 0; i < $tab_str.length; i++) {
                            let $m=$tab_str[i];
                            if (+$rows_unic_val[$i_f][$m['SYSNAME']+'_GRPNG_']===1) {
                                $pr_itg=true;
                                break;
                            }
                        }
                    }
                    //проверяем сменилась ли строка (все отсортировано),если сменилась, то надо перейти на новую
                    let $pr=false;
                    if ($i_f===0) {
                        $pr=true;
                        //виртуальная строка для удобства вычислений
                        $data_f['$rows_unic_val'][-1]=$data_f['$rows_unic_val'][0];
                        $data_f['$rows_unic_val'][-1]['$key_i']=0;
                    }
                    else {
                        for (var i = 0; i < $tab_str.length; i++) {
                            let $mstr=$tab_str[i];
                            if (String($rows_unic_val[$i_f][$mstr['SYSNAME']])!==String($rows_unic_val[$i_f-1][$mstr['SYSNAME']])) {
                                $data_f['$rows_unic_val'][$i_f-1]['$key_i']=0;
                                $pr=true;
                                //добавляем недостающие пустые ячейки
                                for (var i=1; i <= (count_pok_val-$tekCountVal); i++) {
                                    $data_f['tab_html']+='<td class="td_val_val" id="null"></td>';
                                }
                                break;
                            }
                        }
                    }
                    if ($pr) {
                        ++rowsPage;
                        $data_f['tab_html']+='</tr><tr class="'+(($pr_itg) ? 'tr_itog':'tr_tab')+'">';
                        $tab_str.forEach(($m) => {
                            let valueL=$rows_unic_val[$i_f][$m['SYSNAME']];
                            if (valueL===null) {
                                valueL='';
                            }
                            else {
                                if (typeof valueL==='number') {
                                    valueL=String(valueL);    
                                }
                                valueL=(typeof xssMap.tab_str[$m['SYSNAME']]!==undefined)? xss(valueL,xssMap.tab_str[$m['SYSNAME']]):xss(valueL);
                            }
                            $data_f['tab_html']+='<td class="'+(($pr_itg) ? 'td_str_itog':'td_str_val')+'" id="'+$m['SYSNAME']+'">'+valueL+'</td>';
                        });
                        $tekCountVal=0;
                    }
                    //ищем номер набора показателей, который должен быть, чтобы если идут не по порядку добавить пустые ячейки
                    if ($tab_pok.length>0) {
                        if (!$pr_itg) {
                            for (var $key_i = 0; $key_i < $rows_unic_pok.length; $key_i++) {
                                let $mpok_r=$rows_unic_pok[$key_i],
                                    $pr_ok_pok_one=true;
                                for (var $keyp in $mpok_r) {
                                    let $valp=$mpok_r[$keyp];
                                    if (String($rows_unic_val[$i_f][$keyp])!==String($valp)) {
                                        $pr_ok_pok_one=false;
                                        break;
                                    }
                                }
                                if ($pr_ok_pok_one) {
                                    break;
                                }
                            }
                        }
                        else {
                            $key_i=0;
                        }
                        let $key_i_calc=$key_i;
                        if (($pr) & ($key_i!==0)) {
                            ++$key_i_calc;
                        }
                        for (var $j_pok_null = ($data_f['$rows_unic_val'][$i_f-1]['$key_i']+1); $j_pok_null <= ($key_i_calc-1); $j_pok_null++) {
                            for (var $j_pok_null2 = 0; $j_pok_null2 < $tab_val.length; $j_pok_null2++) {
                                $data_f['tab_html']+='<td class="td_val_val" id="null"></td>';
                                ++$tekCountVal;
                            }
                        }
                        $data_f['$rows_unic_val'][$i_f]['$key_i']=$key_i;
                    }
                    $tab_val.forEach(($m) => {
                        ++$tekCountVal;
                        let valueL=$rows_unic_val[$i_f][$m['SYSNAME']];
                        if (valueL===null) {
                            valueL='';
                        }
                        else {
                            if (typeof valueL==='number') {
                                valueL=String(valueL);    
                            }
                            valueL=(typeof xssMap.tab_val[$m['SYSNAME']]!==undefined)? xss(valueL,xssMap.tab_val[$m['SYSNAME']]):xss(valueL);                        
                        }
                        $data_f['tab_html']+='<td class="'+(($pr_itg) ? 'td_val_itog':'td_val_val')+'" id="'+$m['SYSNAME']+'">'+valueL+'</td>';
                    });
                    return $data_f;
                }

                $data['$tab_str']=$tab_str;

                //кол-во показателей помноженное на кол-во значений показателей (необходимо для
                //подсчета кол-ва недостающих ячеек в строке в случае перехода на новую при отрисовки)
                let count_pok_val;
                if ($rows_unic_pok.length>0) {
                    count_pok_val=$rows_unic_pok.length*$tab_val.length;
                }
                else {
                    count_pok_val=$tab_val.length;
                }
                //текущее кол-во значений показателей в строке
                let $tekCountVal=0;
                //конец шапки: дальше строки данных (каждая начинается с '</tr>' - закрытие предыдущей строки)
                const headLen=$data['tab_html'].length;
                for (var $i = 0; $i < $rowCount_unic_val; $i++) {
                    const $data_f=create_table_one_str($data['$rows_unic_val'],$i);
                    $data['$rows_unic_val']=$data_f['$rows_unic_val'];
                    $data['tab_html']+=$data_f['tab_html'];
                }
                if (rowsPage>0) {
                    //добавляем возможные недостающие пустые ячейки
                    for (var i=1; i <= (count_pok_val-$tekCountVal); i++) {
                        $data['tab_html']+='<td class="td_val_val" id="null"></td>';
                    }
                }
                $data['tab_html']+='</tr>';
                if (onlyRows) {
                    //следующая страница: только строки данных - без '<tbody>'+шапки и без '</tr>' в начале
                    $data['tab_html']='<tbody>'+((rowsPage>0)?$data['tab_html'].substring(headLen+('</tr>').length):'')+'</tbody>';
                }
                else {
                    $data['tab_html']+='</tbody>';
                }
            }

            const time02 = performance.now();
            $data['timeCalc']=secondstotime(time02,time01);
            return {
                tab_pok:data.tab_pok,
                tab_pol:data.tab_pol,
                tab_str:data.tab_str,
                tab_val:data.tab_val,
                tab_html:$data['tab_html'],
                tabname:$data.tabname,
                countall:$data.countall,
                dbtype:$dbt,
                timeCalc:$data.timeCalc,
                timeCreateInsert:$data.timeCreateInsert,
                rows_total:rowsTotal,
                rows_page:rowsPage,
                page:pageNum,
                page_size:pageSize,
                only_rows:onlyRows
            };
        } catch (err) {
            console.error('getOlap',err);
            console.log('$data',$data);
            return $data;
        }
        finally {
            if ($conn) {
                try {
                    /*удаление старых таблиц с olap-структурами*/
                    const lifeTimeOLAPtable=24;//в часах
                    let sqlDeleteTabOld;
                    if ($dbt==='mssql') {
                        const request=$conn.request();
                        if (!!tabname) {
                            request.input('tableNameIn', sql.NVarChar(128), tabname);
                        }
                        sqlDeleteTabOld=`DECLARE @tableName NVARCHAR(256);
                                        DECLARE @sql NVARCHAR(250);                                
                                        DECLARE table_cursor CURSOR FOR
                                            SELECT T.TABLE_NAME
                                            FROM INFORMATION_SCHEMA.TABLES T
                                            JOIN sys.objects s ON T.[TABLE_NAME] = s.[name]
                                            WHERE T.TABLE_TYPE LIKE 'BASE TABLE'
                                            AND s.create_date < DATEADD(HOUR, -${lifeTimeOLAPtable}, GETDATE())
                                            AND T.TABLE_NAME LIKE '${prefixDB}%'
                                            ${(!!tabname)? `AND T.TABLE_NAME!=@tableNameIn\n`:``}                                    
                                        OPEN table_cursor;                                
                                        FETCH NEXT FROM table_cursor INTO @tableName;                                
                                        WHILE @@FETCH_STATUS = 0
                                        BEGIN
                                            SET @sql = N'DROP TABLE ' + @tableName;
                                            EXEC sp_executesql @sql;                                
                                            FETCH NEXT FROM table_cursor INTO @tableName;
                                        END;                                
                                        CLOSE table_cursor;
                                        DEALLOCATE table_cursor;`;
                        request.query(sqlDeleteTabOld);
                    }
                    else if ($dbt==='ora') {
                        sqlDeleteTabOld=`BEGIN
                                            FOR t IN (
                                                SELECT OBJECT_NAME
                                                FROM dba_objects
                                                WHERE object_name LIKE '${prefixDB.toUpperCase()}%'
                                                ${(!!tabname)? `AND object_name!=:tableNameIn\n`:``}
                                                AND object_type = 'TABLE'
                                                AND 24 * (SYSDATE - CREATED) > ${lifeTimeOLAPtable}
                                            ) LOOP
                                                EXECUTE IMMEDIATE 'DROP TABLE ' || t.OBJECT_NAME;
                                            END LOOP;
                                        END;`;
                        $conn.execute(sqlDel, (!!tabname)?{tableNameIn:tabname}:{}, opts).then(()=>{
                            try {
                                $conn.close();
                            } catch (err) {
                                console.log(err);
                            }
                        });
                    }
                    else if ($dbt==='pg') {
                        sqlDeleteTabOld=`DO $$
                                        DECLARE
                                            tab_name_c character varying(64);
                                        BEGIN
                                            FOR tab_name_c IN (
                                                SELECT name 
                                                FROM rep_tab_info
                                                WHERE (EXTRACT(EPOCH FROM (NOW() - create_date)) / 3600)>=${lifeTimeOLAPtable}
                                                ${(!!tabname)? `AND name!='${tabname}'`:``}
                                            ) 
                                            LOOP
                                                EXECUTE 'DROP TABLE IF EXISTS '||tab_name_c;
                                                DELETE FROM rep_tab_info WHERE name=tab_name_c;
                                            END LOOP;
                                        END $$;`;
                        //console.log('sqlDeleteTabOld',sqlDeleteTabOld);
                        try {
                            await $conn.query(sqlDeleteTabOld);
                        } catch (err) {
                            console.error('getOlap err sqlDeleteTabOld',err);
                        } finally {
                            try {
                                $conn.release();
                            } catch (err) {
                                console.log(err);
                            }
                        }
                    }
                } catch (err) {
                    console.error('getOlap err del allOldTabs',err);
                    if ($dbt==='pg') {
                        try {
                            $conn.release();
                        } catch (e) {
                            console.log(e);
                        }
                    }
                }
            }
        }
    }

module.exports = post;
