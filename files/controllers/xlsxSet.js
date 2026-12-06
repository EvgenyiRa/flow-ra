const fs=require('fs'),
      resolveInStorage=require('../services/common.js').resolveInStorage,
      path=require('path'),
      ExcelJS = require('exceljs');

async function post(req, res, next) {
    //console.log('req.body',req.body);
    if ((!!req.body.path) & (!!req.body.data)) {
        try {
          //шаблон - только внутри хранилища (см. resolveInStorage)
          const pathXlsx=resolveInStorage(req.body.path);
          if (pathXlsx===null) {
            return res.status(400).end();
          }
          let dirFile=pathXlsx.split(path.sep);
          dirFile.pop();
          dirFile=dirFile.join(path.sep);
          fs.mkdirSync(dirFile, { recursive: true });
          const fileBuffer = Buffer.from(req.body.data, 'base64');
          //fs.writeFileSync(pathXlsx+'.xlsx', fileBuffer);
          //создаем маппинг, кладем рядом с расширением .map
          const workbook = new ExcelJS.Workbook(),
                dolCode=String.fromCharCode(36);
          // use readFile for testing purpose
          await workbook.xlsx.load(fileBuffer);
          //запоминаем все одиночные теги
          const map={data:{}};
                mapSetData=new Set();

          const metaDataPr=true;
          if (metaDataPr) {
            map.metadata={};
            map.metadataRows={};
          }
          workbook.eachSheet(function(sheet, sheetId) {
              //console.log('sheetId',sheetId);
              //const metaDataPr=(sheet.getRow(1).getCell(1).value==='Metadata');
              /*const metaDataPr=true;
              if (metaDataPr) {
                if (!map.hasOwnProperty('metadata')) {
                    map.metadata={};
                    map.metadataRows={};
                }
              }*/
              map.metadataRows[sheetId]={};
              sheet.eachRow((row, rowNumber) => {
                let prSearchTab=false,
                    prUpd=false;
                if (metaDataPr) {
                    const cellMetaVal=row.getCell(1).value;
                    if (typeof cellMetaVal==='string') {
                      if (cellMetaVal!=='') {
                        const cellMetaMass=cellMetaVal.split('.');
                        if (cellMetaMass.length>1) {
                          map.metadataRows[sheetId][rowNumber]=cellMetaVal;
                          if (!map.metadata.hasOwnProperty(cellMetaMass[0])) {
                              map.metadata[cellMetaMass[0]]={};
                          }
                          if (!map.metadata[cellMetaMass[0]].hasOwnProperty(cellMetaMass[2])) {
                              map.metadata[cellMetaMass[0]][cellMetaMass[2]]={};
                          }
                          if (!map.metadata[cellMetaMass[0]][cellMetaMass[2]].hasOwnProperty('sheetId')) {
                            map.metadata[cellMetaMass[0]][cellMetaMass[2]]['sheetId']=sheetId;
                          }
                          if (!map.metadata[cellMetaMass[0]][cellMetaMass[2]].hasOwnProperty('begIndex')) {
                            map.metadata[cellMetaMass[0]][cellMetaMass[2]]['begIndex']=rowNumber;
                          }
                          if (!map.metadata[cellMetaMass[0]][cellMetaMass[2]].hasOwnProperty(cellMetaMass[1])) {
                            map.metadata[cellMetaMass[0]][cellMetaMass[2]][cellMetaMass[1]]=[];
                          }
                          map.metadata[cellMetaMass[0]][cellMetaMass[2]][cellMetaMass[1]].push(rowNumber);
                          if (cellMetaMass.length>3) {
                            const sysName=cellMetaMass[3].toUpperCase();
                            let prAdd=true;
                            let i;
                            if (!map.metadata[cellMetaMass[0]][cellMetaMass[2]].hasOwnProperty(cellMetaMass[1]+'SysName')) {
                                map.metadata[cellMetaMass[0]][cellMetaMass[2]][cellMetaMass[1]+'SysName']=[];
                                i=0;
                            }
                            else {
                              for (i = 0; i < map.metadata[cellMetaMass[0]][cellMetaMass[2]][cellMetaMass[1]+'SysName'].length; i++) {
                                const oneEl=map.metadata[cellMetaMass[0]][cellMetaMass[2]][cellMetaMass[1]+'SysName'][i];
                                if (oneEl.val===sysName) {
                                    prAdd=false;
                                    break;
                                }
                              }
                            }
                            if (prAdd) {
                              map.metadata[cellMetaMass[0]][cellMetaMass[2]][cellMetaMass[1]+'SysName'].push({
                                val:sysName,
                                rows:[]
                              });
                            }
                            /*console.log('prAdd',prAdd)
                            console.log('Group',cellMetaMass[1])
                            console.log('i',i);*/
                            map.metadata[cellMetaMass[0]][cellMetaMass[2]][cellMetaMass[1]+'SysName'][i].rows.push(rowNumber);
                          }
                          if (cellMetaMass[1]==='Master') {
                            if (!map.metadata[cellMetaMass[0]][cellMetaMass[2]].hasOwnProperty('masterName')) {
                                const rowValues=row.values;
                                for (var i = 2; i < rowValues.length; i++) {
                                  const cellMatch = rowValues[i].match(/(\$)([A-Za-z0-9_\.]{3,100})(\$)/g);
                                  //console.log('match',cellMatch);
                                  if (cellMatch!==null) {
                                    const attrKeyUp=cellMatch[0].toUpperCase(),
                                          attrKey=attrKeyUp.substring(1).slice(0, -1),
                                          indexT=attrKey.indexOf('.');
                                    if (indexT>-1) {
                                        map.metadata[cellMetaMass[0]][cellMetaMass[2]]['masterName']=attrKey.substring(0,indexT);
                                        break;
                                    }
                                  }
                                }
                            }
                          }
                        }
                      }
                    }
                }
                row.eachCell(function(cell, colNumber) {
                  //console.log('Cell ' + colNumber + ' = ' + cell.value);
                  let prSearchData=(typeof cell.value==='string');
                  if ((metaDataPr) & (prSearchData)) {
                      if (colNumber===1) {
                          prSearchData=false;
                      }
                  }
                  if ((cell.value!=='') & (prSearchData)) {
                    const cellMatch = cell.value.match(/(\$)([^\$]{2,100})(\$)/g),
                          cellMatchSuccess=[];
                    if (cellMatch!==null) {
                        //console.log('cellMatch',cellMatch);
                        cellMatch.forEach((item,index) => {
                          if (/(\$)([A-Za-z0-9_\.]{2,100})(\$)/.test(item)) {
                              cellMatchSuccess.push(item);
                          }
                          else {
                              if (!map.hasOwnProperty('tagsError')) {
                                 map['tagsError']=new Set();
                              }
                              map['tagsError'].add(item.toUpperCase().substring(1).slice(0, -1));
                          }
                        })
                    }
                    //console.log('match',cellMatch);
                    if (cellMatchSuccess.length>0) {
                        cellMatchSuccess.forEach((item) => {
                            const attrKeyUp=item.toUpperCase(),
                                  attrKey=attrKeyUp.substring(1).slice(0, -1),
                                  indexT=attrKey.indexOf('.');
                            //console.log('attrKey',attrKey);
                            if (item!==attrKeyUp) {
                              cell.value=cell.value.split(item).join(attrKeyUp);
                              prUpd=true;
                            }
                            if (indexT>-1) {
                              let prOkT=true;
                              const countT=attrKey.split('.').length;
                              if (countT!=2) {
                                  prOkT=false;
                                  //console.log('No count',attrKey,countT);
                              }
                              else {
                                if ((indexT===0) || (indexT===(attrKey.length-1))) {
                                    prOkT=false;
                                    //console.log('No indexT',attrKey);
                                }
                              }
                              if (!prOkT) {
                                if (!map.hasOwnProperty('tagsError')) {
                                   map['tagsError']=new Set();
                                }
                                map['tagsError'].add(attrKey);
                              }
                              else {
                                //таблицы
                                const tabKey=attrKey.substring(0,indexT);
                                let tabCol=attrKey.substring(indexT+1);
                                if (!map.hasOwnProperty('tabs')) {
                                  map.tabs={};
                                  map.tabsUniqe={};
                                }
                                if (!map.tabs.hasOwnProperty(sheetId)) {
                                    map.tabs[sheetId]={};
                                }
                                const grAttrI=attrKey.indexOf('.GROUP.');
                                if (grAttrI===-1) {
                                  //в одной строке только одна таблица!
                                  if (!map.tabs[sheetId].hasOwnProperty(rowNumber)) {
                                    map.tabs[sheetId][rowNumber]={colNumber:colNumber,tabKey:tabKey};
                                  }
                                }
                                else {
                                    tabCol=attrKey.substring(grAttrI+7);
                                    if (map.tabs[sheetId].hasOwnProperty(rowNumber-1)) {
                                      if (!map.tabs[sheetId][rowNumber-1].hasOwnProperty('group')) {
                                          map.tabs[sheetId][rowNumber-1].group=new Set();
                                      }
                                      map.tabs[sheetId][rowNumber-1].group.add(tabCol);
                                    }
                                }
                                if (!map.tabsUniqe.hasOwnProperty(tabKey)) {
                                  map.tabsUniqe[tabKey]=new Set();
                                }
                                map.tabsUniqe[tabKey].add(tabCol);
                              }
                            }
                            else {
                              mapSetData.add(attrKey);
                              if (!map.data.hasOwnProperty(sheetId)) {
                                map.data[sheetId]={}
                              }
                              if (!map.data[sheetId].hasOwnProperty(rowNumber)) {
                                map.data[sheetId][rowNumber]={};
                              }
                              if (!Array.isArray(map.data[sheetId][rowNumber][colNumber])) {
                                  map.data[sheetId][rowNumber][colNumber]=[];
                              }
                              if (map.data[sheetId][rowNumber][colNumber].indexOf(attrKey)===-1) {
                                  map.data[sheetId][rowNumber][colNumber].push(attrKey)
                              }
                            }
                        });
                    }
                  }
                });
                if (prUpd) {
                  row.commit();
                }
              })
          });
          await workbook.xlsx.writeFile(pathXlsx+'.xlsx');
          if (metaDataPr) {
            //вычисляем нижние границы объектов,
            //добавляем сис. колонки в раздел колонок таблиц
            for (let kMeta in map.metadata) {
              for (let kName in map.metadata[kMeta]) {
                map.metadata[kMeta][kName]['endIndex']=map.metadata[kMeta][kName]['begIndex'];
                for (let kAttr in map.metadata[kMeta][kName]) {
                  if (['begIndex','sysName','masterName',kName+'SysName'].indexOf(kAttr)<0) {
                    if (Array.isArray(map.metadata[kMeta][kName][kAttr])) {
                        map.metadata[kMeta][kName][kAttr].forEach((kItem) => {
                            if (typeof kItem==='number') {
                              if (map.metadata[kMeta][kName]['endIndex']<kItem) {
                                  map.metadata[kMeta][kName]['endIndex']=kItem
                              }
                            }
                        });
                    }
                  }
                }
                if ((kMeta==='Table') & (map.metadata[kMeta][kName].hasOwnProperty(kName+'SysName'))) {
                    map.metadata[kMeta][kName][kName+'SysName'].forEach((item) => {
                        map.tabsUniqe[map.metadata[kMeta][kName]['masterName']].add(item.val);
                    });
                }
              }
            }
            //проверяем "дыры" в метатегах: если они есть, пишем инфу об этом
            const addMetaErr=(sheetIdIn,rowId,value)=>{
              if (!map.hasOwnProperty('metadataErr')) {
                  map.metadataErr={};
              }
              if (!map.metadataErr.hasOwnProperty(sheetIdIn)) {
                  map.metadataErr[sheetIdIn]={};
              }
              map.metadataErr[sheetIdIn][rowId]=value;
            }
            for (let kMeta in map.metadata) {
              for (let kName in map.metadata[kMeta]) {
                for (let i = +map.metadata[kMeta][kName]['begIndex']; i <= +map.metadata[kMeta][kName]['endIndex']; i++) {
                    if (!map.metadataRows[map.metadata[kMeta][kName]['sheetId']].hasOwnProperty(i)) {
                      addMetaErr(map.metadata[kMeta][kName]['sheetId'],i,`Отсутствует метатег для ${kMeta} ${kName}`);
                    }
                }
                //в последней строке с метаописанием не должно быть вертикальных мержей
                //иначе это не последняя строка (забыли указать метаописание для последней строки)
                const worksheet=workbook.getWorksheet(+map.metadata[kMeta][kName]['sheetId']);
                worksheet.getRow(map.metadata[kMeta][kName]['endIndex'])
                         .eachCell(function(cell, colNumber) {
                  const dimensions=worksheet.getMergeByAddress(map.metadata[kMeta][kName]['endIndex'],colNumber);
                  if (dimensions!==null) {
                      if (dimensions.bottom>map.metadata[kMeta][kName]['endIndex']) {
                        addMetaErr(map.metadata[kMeta][kName]['sheetId'],
                                   map.metadata[kMeta][kName]['endIndex'],
                                   `Неправильно указан последний метатег для ${kMeta} ${kName}`)
                      }
                  }
                });
              }
            }
          }
          //приводим к необходимому виду для преобразования в JSON
          map.dataUniqe=Array.from(mapSetData);
          if (map.hasOwnProperty('tabs')) {
            for (let key in map.tabsUniqe) {
                map.tabsUniqe[key]=[...map.tabsUniqe[key]];
            }
            for (let sheetId in map.tabs) {
              for (let rowNumber in map.tabs[sheetId]) {
                if (map.tabs[sheetId][rowNumber].hasOwnProperty('group')) {
                  map.tabs[sheetId][rowNumber].group=[...map.tabs[sheetId][rowNumber].group];
                }
              }
            }
          }
          if (map.hasOwnProperty('tagsError')) {
             map['tagsError']=[...map['tagsError']];
          }
          //console.log('map',map);
          //console.log('map',JSON.stringify(map));
          //console.log('mapSetData',mapSetData);
          fs.writeFileSync(pathXlsx+'.map', JSON.stringify(map));
          return res.status(200).json({ result: 'ok' });
        } catch (err) {
          console.error(err);
          return res.status(200).json({ result: 'error' });
        }
    }
    else {
        return res.status(200).json({ result:'error body.data' });
    }
}

module.exports.post = post;
