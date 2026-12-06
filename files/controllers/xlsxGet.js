const fs=require('fs'),
      path=require('path'),
      resolveInStorage=require('../services/common.js').resolveInStorage,
      ExcelJS = require('exceljs'),
      lzString=require('lz-string');

async function post(req, res, next) {
      //console.log('req.body',req.body);
    try {
      /**/
      //шаблон - только внутри хранилища (см. resolveInStorage)
      const pathXLSX=resolveInStorage(req.body?.path);
      if (pathXLSX===null) {
        return res.status(400).end();
      }
      const workbook = new ExcelJS.Workbook();
      // use readFile for testing purpose
      await workbook.xlsx.readFile(pathXLSX+'.xlsx');
      //await workbook.xlsx.load(fileBuffer);
      //получаем мапинг
      const fileMapVal=fs.readFileSync(pathXLSX+'.map','utf8'),
            map=JSON.parse(fileMapVal);
      //подготавливаем данные
      const rowInsert={};
      let lzstring=false,
          rows= req.body.rows;
      if (typeof req.body['lzstring']==='boolean') {
        lzstring=req.body['lzstring']  
      } 
      if (!!rows) {
        if (lzstring) {
          rows=lzString.decompressFromUTF16(rows);
          rows=JSON.parse(rows);
        }        
        for (var key in rows[0]) {
            rowInsert[key.toUpperCase()]=rows[0][key];
        }
      }
      //меняем все одиночные теги
      for (var sheetIdStr in map.data) {
        const sheetId=+sheetIdStr,
              worksheet=workbook.getWorksheet(sheetId);
        for (var rowNumberStr in map.data[sheetIdStr]) {
            const rowNumber=+rowNumberStr,
                  row=worksheet.getRow(rowNumber);
            for (var colNumberStr in map.data[sheetIdStr][rowNumberStr]) {
                const colNumber=+colNumberStr,
                      col=row.getCell(colNumber);
                map.data[sheetIdStr][rowNumberStr][colNumberStr].forEach((item) => {
                  const keyGroup=`$${item}$`,
                        itemAdd=(rowInsert[item]===null)?'':rowInsert[item],
                        rGINsplit=col.value.split(keyGroup);
                  if ((rGINsplit.length===2) & (typeof itemAdd==='number') & (rGINsplit[0]==='') & (rGINsplit[1]==='')) {
                    col.value=itemAdd;
                  }
                  else {
                    col.value=rGINsplit.join(itemAdd);
                  }
                });
            }
            row.commit();
        }
      }

      //удаляем первую колонку (в ней разметка)
      workbook.eachSheet(function(sheet, sheetId) {
        if (Array.isArray(sheet.columns)) {
          if (sheet.columns.length>0) {
            sheet.spliceColumns(1,1);
          }   
        }    
        //В следующую за последней строкой добавляем в первую колонку пробел,
        //чтобы корректно удалялись строки (если удаляемая строка является последней, то удаления не происходит)
        //sheet.addRow([' ']);       
      });

      //работа с таблицами
      //проверка наличия данных для таблицы
      const checkTab=(keyTab)=>{
          let result=false;
          if (req.body.hasOwnProperty('tabs')) {
            if (req.body.tabs.hasOwnProperty(keyTab)) {
              if (Array.isArray(req.body.tabs[keyTab])) {
                if (req.body.tabs[keyTab].length>0) {
                  return true;
                }
              }
            }
          }
          return result;
      }
      //объект сдвигов
      const mapShift={};
      if (map.hasOwnProperty('metadata')) {
        if (map.metadata.hasOwnProperty('Table')) {
          if (!!req.body.tabs) {
            if (lzstring) {
              req.body.tabs=lzString.decompressFromUTF16(req.body.tabs);
              req.body.tabs=JSON.parse(req.body.tabs);
            }
          }
          for (let keySys in map.metadata.Table) {
            const keyTab=map.metadata.Table[keySys]['masterName'],
                  key=map.metadata.Table[keySys]['sheetId'].toString(),
                  keyNum=+map.metadata.Table[keySys]['sheetId'],
                  begIndex=+map.metadata.Table[keySys]['begIndex'],
                  worksheet=workbook.getWorksheet(keyNum);
            //текущий сдвиг, если на листе больше одной таблицы
            if (!mapShift.hasOwnProperty(key)) {
              mapShift[key]=0;
            }
            //console.log('key',key);
            if ((!checkTab(keyTab)) || (!map.metadata.Table[keySys].hasOwnProperty('Master'))) {
              let delEmptyTabOff=false;
              if (typeof req.body['delEmptyTabOff']==='boolean') {
                delEmptyTabOff=req.body['delEmptyTabOff'];
              }
              if (!delEmptyTabOff) {
                //удаляем все строки, относящиеся к таблице
                const countDel=map.metadata.Table[keySys]['endIndex']-begIndex+1;
                //если удаляемые строки находятся в самом конце, то их не возможно удалить
                //необходимо добавить столько же пустых строк сколько собираемся удалять
                if (worksheet.rowCount===map.metadata.Table[keySys]['endIndex']) {
                  for (let nRow = 0; nRow < countDel; nRow++) {
                    worksheet.addRow([' ']);
                  }
                }
                worksheet.spliceRows(begIndex+mapShift[key], countDel);
                mapShift[key]-=countDel;
              }
              else {
                const regVal=new RegExp(`(\\$${keyTab}\\.)([A-Za-z0-9_]{2,100})(\\$)`, 'gi');
                for (let indexRow = begIndex; indexRow <= map.metadata.Table[keySys]['endIndex']; indexRow++) {
                  const rowEmpty=worksheet.getRow(indexRow);
                  rowEmpty.eachCell(function(cell, colNumber) {
                    cell.value=cell.value.replace(regVal, "");
                  })  
                }
              }
            }
            else {
               //console.log('key2',key2);
               const mapMetadataTable={};
               let begKey='(\\$'+keyTab+'\\.';

               const rowColNameUp={};
               map.metadata.Table[keySys].colsNameUpMap={};
               for (let keyOneCol in req.body.tabs[keyTab][0]) {
                  const colUp=keyOneCol.toUpperCase();
                  rowColNameUp[colUp]=keyOneCol;
                  map.metadata.Table[keySys].colsNameUpMap[keyOneCol]=colUp;
               }               

               //console.log('map.metadata',map.metadata);
               const getMapTableOne=(tabAttr)=>{
                 mapMetadataTable[tabAttr]=[];
                 const addOneGroup=(groupOneIn)=>{
                   mapMetadataTable[tabAttr].push({
                     insert:[],
                     colsIndex:[],
                     styleMerge:[],
                     colsName:new Set(),
                     mapAfterIns:[]
                   });
                   const tekIndex=mapMetadataTable[tabAttr].length-1;
                   let begRow,
                       endRow;
                   if (!!groupOneIn) {
                      begRow=groupOneIn.rows[0];
                      endRow=groupOneIn.rows[groupOneIn.rows.length-1];
                   }
                   else {
                     begRow=map.metadata.Table[keySys][tabAttr][0];
                     endRow=map.metadata.Table[keySys][tabAttr][map.metadata.Table[keySys][tabAttr].length-1];
                   }
                   for (let key2Num = begRow; key2Num <= endRow; key2Num++) {
                     const rowGroup={},
                           rowMapGroup={},
                           rowGroupIns=[],
                           rowGroupIndex=mapShift[key]+key2Num,
                           rowGroupGet=worksheet.getRow(rowGroupIndex);
                       //console.log('rowGroupIndex',rowGroupIndex);
                       rowGroup.height=rowGroupGet.height;
                       rowGroupGet.eachCell(function(cell, colNumber) {
                         //console.log('cell',cell);
                         //console.log('cell._column._merges',cell._column._merges);
                         //запоминаем стили и мержи
                         //в jexcel нет средств клонирования строки в произвольное место
                         //особенно в таком красивом виде))
                         rowGroup[colNumber]={
                             style:cell.style,
                             merge:worksheet.getMergeByAddress(cell._address)
                         };
                         let cellValue=cell.value;
                         if ((typeof cellValue==='undefined') || (cellValue==='null')) {
                            cellValue=' ';
                         }
                         rowGroupIns.push(cellValue);
                         if (typeof cell.value==='string') {
                           if (cell.value!=='') {
                             for (let item in req.body.tabs[keyTab][0]) {
                               const keyOne=new RegExp(begKey+item+ '\\$)', 'gi' );
                               if (keyOne.test(cell.value)) {
                                   mapMetadataTable[tabAttr][tekIndex].colsName.add(item);
                                   if (!rowMapGroup.hasOwnProperty(item)) {
                                     rowMapGroup[item]=[];
                                   }
                                   rowMapGroup[item].push(colNumber-1);
                               }
                             }
                           }
                         }
                       });
                       mapMetadataTable[tabAttr][tekIndex].styleMerge.push(rowGroup);
                       mapMetadataTable[tabAttr][tekIndex].colsIndex.push(rowMapGroup);
                       mapMetadataTable[tabAttr][tekIndex].insert.push(rowGroupIns);
                   };
                   if (!!groupOneIn) {
                     const sysNameUp=groupOneIn.val;
                     if (rowColNameUp.hasOwnProperty(sysNameUp)) {
                        mapMetadataTable[tabAttr][tekIndex].colsName.add(rowColNameUp[sysNameUp]);
                     }
                   }
                   mapMetadataTable[tabAttr][tekIndex].colsName=[...mapMetadataTable[tabAttr][tekIndex].colsName];
                 };

                 if (map.metadata.Table[keySys].hasOwnProperty(tabAttr+'SysName')) {
                   //console.log('map.metadata.Table[keySys]',map.metadata.Table[keySys][tabAttr+'SysName']);
                   map.metadata.Table[keySys][tabAttr+'SysName'].forEach((groupOne) => {
                     addOneGroup(groupOne,map.metadata.Table[keySys][tabAttr+'SysName']);
                   });
                 }
                 else {
                    addOneGroup();
                 }
               }

               getMapTableOne('Master');
               //маппинг группировок
               if (map.metadata.Table[keySys].hasOwnProperty('Group')) {
                  getMapTableOne('Group');
               }
               if (map.metadata.Table[keySys].hasOwnProperty('GroupFooter')) {
                 getMapTableOne('GroupFooter');
               }
               if (map.metadata.Table[keySys].hasOwnProperty('Footer')) {
                 getMapTableOne('Footer');
               }
               //console.log('mapMetadataTable',mapMetadataTable['GroupFooter']);

               //создаем массив для добавления в worksheet
               const rowsIns=[];
               //console.log('req.body.tabs',req.body.tabs);
               //console.log('rowMap',rowMap);
               const getSortGroup=(attr,indexIn,a,b)=>{
                 let res=0;
                 if (typeof a==='undefined') {
                   return 1;
                 }
                 let colsName;
                 if (Array.isArray(indexIn)) {
                    colsName=indexIn;
                 }
                 else {
                    colsName=mapMetadataTable[attr][indexIn].colsName;
                 }
                 for (let iSG = 0; iSG < colsName.length; iSG++) {
                   const col=colsName[iSG];
                   if (typeof a[col]==='number') {
                       res=a[col]-b[col];
                   }
                   else {
                       res=a[col].localeCompare(b[col]);
                   }
                   if (res!==0) {
                     return res;
                     break;
                   }
                 }
                 return res;
               }

               let tekGroup={},
                   key2Num=map.metadata.Table[keySys].Master[0]+mapShift[key];
               //console.log('key2Num',key2Num);
               const keyAttrBeg='$'+keyTab+'.';

               const setOneGroup=(tabAttrIn,indexGroupIn,itemIn)=>{
                 //console.log('tabAttrIn',tabAttrIn,'indexGroupIn',indexGroupIn);
                 //console.log('mapMetadataTable[tabAttrIn][indexGroupIn]',mapMetadataTable[tabAttrIn][indexGroupIn]);
                 mapMetadataTable[tabAttrIn][indexGroupIn].colsIndex.forEach((rowMapOne,colsIndexOneI) => {
                   const rowGroupInsNew=[...mapMetadataTable[tabAttrIn][indexGroupIn].insert[colsIndexOneI]];
                   for (let item2 in rowMapOne) {
                      const keyGroup=keyAttrBeg+map.metadata.Table[keySys].colsNameUpMap[item2]+'$',
                            itemAdd=(itemIn[item2]===null)?'':itemIn[item2];
                      //console.log('keyGroup',keyGroup); 
                      //console.log('mapMetadataTable[tabAttrIn][indexGroupIn].colsName',mapMetadataTable[tabAttrIn][indexGroupIn].colsName);    
                      rowMapOne[item2].forEach((item3) => {
                          //console.log('item3',item3);
                          if (typeof rowGroupInsNew[item3]==='string') {
                            const rGINsplit=rowGroupInsNew[item3].split(keyGroup);
                            if ((rGINsplit.length===2) & (typeof itemAdd==='number') & (rGINsplit[0]==='') & (rGINsplit[1]==='')) {
                              rowGroupInsNew[item3]=itemAdd;
                            }
                            else {
                              rowGroupInsNew[item3]=rGINsplit.join(itemAdd);
                            }
                          }
                      });
                   };
                   //console.log('rowGroupInsNew',rowGroupInsNew);
                   mapMetadataTable[tabAttrIn][indexGroupIn].mapAfterIns.push(rowsIns.length+key2Num);
                   rowsIns.push(rowGroupInsNew);
                 });
               }

               if ((map.metadata.Table[keySys].hasOwnProperty('Group')) || (map.metadata.Table[keySys].hasOwnProperty('GroupFooter'))) {
                 let nameGroup;
                 if (map.metadata.Table[keySys].hasOwnProperty('Group')) {
                   key2Num=map.metadata.Table[keySys].Group[0]+mapShift[key];
                   nameGroup='Group';
                 }
                 else {
                   nameGroup='GroupFooter';
                 }
                 //если есть группировки, то надо отсортировать по ним
                 //для правильной сортировки объединяем все поля в одном массиве
                 let cols;
                 if (mapMetadataTable[nameGroup].length>1) {
                   cols=new Set();
                   mapMetadataTable[nameGroup].forEach((item) => {
                     item.colsName.forEach((item2) => {
                       cols.add(item2);
                     })
                   });
                   cols=[...cols];
                 }
                 else {
                    cols=mapMetadataTable[nameGroup][0].colsName;
                 }
                 req.body.tabs[keyTab]=req.body.tabs[keyTab].sort((a,b)=>getSortGroup(nameGroup,cols,a,b));
                 if (map.metadata.Table[keySys].hasOwnProperty('GroupFooter')) {
                   //Для GroupFooter необходимо для правильной работы
                   //и большей читабельности кода задать обратный порядок полей/групп
                   //т.к. пользователи при многоуровневой группировке задают порядок "как есть" (как пользователь это видит сейчас на листе)
                   mapMetadataTable['GroupFooter']=mapMetadataTable['GroupFooter'].reverse();
                   tekGroup['GroupFooter']=req.body.tabs[keyTab][0];
                 }
               }

               //console.log('mapMetadataTable',mapMetadataTable['GroupFooter']);
               for (var k = 0; k < req.body.tabs[keyTab].length; k++) {
                 const item=req.body.tabs[keyTab][k];
                 const setOneGroupMass=(nameGroupIn)=>{
                   for (let keyMapMetaTxt in mapMetadataTable[nameGroupIn]) {
                     let resSort=0;
                     const keyMapMetaT=+keyMapMetaTxt;
                     //console.log('nameGroupIn',nameGroupIn,'tekGroup[nameGroupIn]',tekGroup[nameGroupIn]);
                     resSort=getSortGroup(nameGroupIn,keyMapMetaT,tekGroup[nameGroupIn],item);
                     //console.log('keyMapMetaT',keyMapMetaT);
                     //console.log('resSort',resSort);
                     if (resSort!==0) {
                        if (nameGroupIn==='Group') {
                          //setOneGroup(nameGroupIn,keyMapMetaT,item);
                          for (let tekKeyMapMetaT = keyMapMetaT; tekKeyMapMetaT < mapMetadataTable[nameGroupIn].length; tekKeyMapMetaT++) {
                            setOneGroup(nameGroupIn,tekKeyMapMetaT,item);
                          }
                        }
                        else {
                          for (let tekKeyMapMetaT = (mapMetadataTable[nameGroupIn].length-1); tekKeyMapMetaT >= keyMapMetaT; tekKeyMapMetaT--) {
                            setOneGroup(nameGroupIn,tekKeyMapMetaT,tekGroup[nameGroupIn]);
                          }
                        }
                        tekGroup[nameGroupIn]=item;
                        break;
                     }
                   }
                 }

                 if (map.metadata.Table[keySys].hasOwnProperty('GroupFooter')) {
                   //чтобы не усложнять код и увеличить его читабельность
                   //всегда выполняем setOneGroupMass, хотя можно дополнительно
                   //индексировать Group при его наличии,
                   //но т.к. в GroupFooter поля идут в обратном порядке по отношение к  Group,
                   //то добавляемая сложность проигрывает по отношению к выигрышу в производительности,
                   //плюс возможно содержание различного сочетания полей, что получится совсем ппц
                   setOneGroupMass('GroupFooter');
                 }
                 if (map.metadata.Table[keySys].hasOwnProperty('Group')) {
                   setOneGroupMass('Group');
                 }
                 setOneGroup('Master',0,item);
               }

               if (map.metadata.Table[keySys].hasOwnProperty('GroupFooter')) {
                 for (let tekKeyMapMetaT = (mapMetadataTable['GroupFooter'].length-1); tekKeyMapMetaT >= 0; tekKeyMapMetaT--) {
                   setOneGroup('GroupFooter',tekKeyMapMetaT,req.body.tabs[keyTab][req.body.tabs[keyTab].length-1]);
                 }
               }
               if (map.metadata.Table[keySys].hasOwnProperty('Footer')) {
                 setOneGroup('Footer',0,req.body.tabs[keyTab][req.body.tabs[keyTab].length-1]);
               }

               //console.log('rowsIns',rowsIns);
               const countDel=map.metadata.Table[keySys].endIndex-key2Num+mapShift[key]+1;
               //console.log('countDel',countDel);
               //console.log('key2Num',key2Num);
               //console.log('rowsIns',JSON.stringify(rowsIns));
               worksheet.spliceRows(key2Num, countDel, rowsIns);
               //console.log('rowGroup',rowGroup);
               //console.log('map.tabs[key][key2].groupMap',map.tabs[key][key2].groupMap);

               //добавляем запомненные мержи
               for (let keyAttrTab in mapMetadataTable) {
                   const setOneGroupStyleMerge=(groupIndexIn,itemIn,iStyle)=>{
                     //console.log('itemIn',itemIn);
                     const rowGroupGet=worksheet.getRow(itemIn);
                     rowGroupGet.height=mapMetadataTable[keyAttrTab][groupIndexIn].styleMerge[iStyle].height;
                     rowGroupGet.eachCell(function(cell, colNumber) {
                       const cellOne=mapMetadataTable[keyAttrTab][groupIndexIn].styleMerge[iStyle][colNumber];
                       if (!!cellOne) {
                         if (cellOne.hasOwnProperty('style')) {
                           cell.style=cellOne.style;
                         }
                         if (cellOne.hasOwnProperty('merge')) {
                           if (cellOne.merge!==null) {
                               //console.log('cellOne.merge',cellOne.merge);
                               try {
                                 const deltaMerge=itemIn-cellOne.merge.model.top;
                                 worksheet.mergeCells(itemIn,cellOne.merge.model.left,cellOne.merge.model.bottom+deltaMerge,cellOne.merge.model.right);
                               } catch (err) {
                                 //баг в библиотеке: несуществующие мержи, которые были до сдвига (вставки строк в таблицу)
                                 //определяются как существующие, поэтому падает в ошибку
                                 //поправили либу, делаем подмену файла src/node_modules/exceljs/lib/doc/worksheet.js
                                 //, но обработку исключений оставили
                                 console.error(err);
                               }
                           }
                         }
                       }
                     });
                   }

                   for (let k in mapMetadataTable[keyAttrTab]) {
                     let mapAfterInsIndex=0;
                     for (let j = 0; j < (mapMetadataTable[keyAttrTab][k].mapAfterIns.length/mapMetadataTable[keyAttrTab][k].styleMerge.length); j++) {
                        for (let i = 0; i < mapMetadataTable[keyAttrTab][k].styleMerge.length; i++) {
                          const rowId=mapMetadataTable[keyAttrTab][k].mapAfterIns[mapAfterInsIndex];
                          setOneGroupStyleMerge(k,rowId,i);
                          ++mapAfterInsIndex;
                        }
                     }
                   };
                 }
               mapShift[key]+=rowsIns.length-countDel;
            }
            //test 20
            //break;
          }
        }
      }
      const bufferXLSX = await workbook.xlsx.writeBuffer();
      return res.status(200).json({ base64:bufferXLSX.toString('base64') });

  } catch (err) {
    console.error(err);
    return res.status(200).json({ base64:'error' });
  }

}

module.exports.post = post;
