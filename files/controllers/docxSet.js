const fs=require('fs'),
      path=require('path'),
      webServer=require('../config/web-server.js'),
      getFiles=require('../services/common.js').getFiles,
      deleteFolderRecursive=require('../services/common.js').deleteFolderRecursive,
      {resolveInStorage,isInsideDir}=require('../services/common.js'),
      xpath = require('xpath'),
      JSZip = require("jszip"),
      DOMParser = require('xmldom').DOMParser,
      XMLSerializer = require( 'xmldom' ).XMLSerializer;

async function post(req, res, next) {
    if ((!!req.body.path) & (!!req.body.data)) {
      try {
        const new_zip = new JSZip(),
              zip=await new_zip.loadAsync(req.body.data, {base64: true, checkCRC32: true}),
              //каталог шаблона - только внутри хранилища (см. resolveInStorage)
              pathDocx=resolveInStorage(req.body.path);
        if (pathDocx===null) {
          return res.status(400).end();
        }
        deleteFolderRecursive(pathDocx);
        //console.log(zip.files);
        //let encodedString = iconv.decode(zip.files['word\\document.xml']._data, 'utf8');
        for (var key in zip.files) {
          //console.log('file '+key,zip.files[key]);
          const getKeyCol=(inKey)=>{
            let keyCol=inKey;
            if (keyCol.indexOf('\\')>-1) {
                keyCol=keyCol.split('\\').join(path.sep);
            }
            else {
                keyCol=keyCol.split('/').join(path.sep);
            }
            return keyCol;
          }
          const keyCol=getKeyCol(key);

          const pathFile=path.normalize(pathDocx+path.sep+keyCol);
          //имя из архива с "../" записало бы файл вне каталога шаблона (zip slip)
          if (!isInsideDir(pathDocx,pathFile)) {
            console.log('docxSet: имя файла в архиве вне каталога',key);
            continue;
          }
          let dirFile=pathFile.split(path.sep);
          if (!zip.files[key].dir) {
            dirFile.pop();
            dirFile=dirFile.join(path.sep);
            fs.mkdirSync(dirFile, { recursive: true });
            //console.log(key);
            const nodebufferZ = await zip.files[key].async("nodebuffer");
            if (keyCol==='word'+path.sep+'document.xml') {
                let doc = new DOMParser().parseFromString(nodebufferZ.toString('utf8'), 'text/xml');
                //console.log(doc);
                let nodes = xpath.select("//*[local-name() = 't']", doc);
                const dolCode=String.fromCharCode(36);
                let tekVar='';
                //делаем конкатенацию для переменных шаблона: word может разбить целое слово на несколько xml-блоков
                //из-за чего потом трудно делать замену на данные из БД
                nodes.forEach((item,i) => {
                  if (item.hasOwnProperty('childNodes')) {
                    const y=item.childNodes[0];
                    if (y.hasOwnProperty('data')) {
                      const txt=y.data;
                      /*console.log('txt',txt);
                      console.log('tekVar',tekVar);*/
                      if (txt.indexOf(dolCode)>-1) {
                        let txtDol=txt.split(dolCode);
                        if (txtDol.length===2) {
                            if (tekVar.length===0) {
                              if (txtDol[0].length>0) {
                                  y.data=txtDol[0];
                              }
                              else {
                                  item.parentNode.parentNode.removeChild(item.parentNode);
                              }
                              tekVar=dolCode+txtDol[1];
                            }
                            else {
                              tekVar+=txtDol[0]+dolCode;
                              y.data=tekVar;
                              //проверяем наличие тега указания языка:
                              //если текущий дом содержал только знак доллара, то тег языка не указывается,
                              //но т.к. мы переносим на замыкающий знак доллара все значение переменной, то надо указать
                              //иначе потом открывается с ошибкой
                              //const langDom=item.parentNode.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'lang');
                              const langDom=item.parentNode.getElementsByTagName('w:lang');
                              if (langDom.length===0) {
                                //const domForAdd=item.parentNode.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'rPr'),
                                const domForAdd=item.parentNode.getElementsByTagName('w:rPr'),
                                      newel=doc.createElement("w:lang");
                                if (domForAdd.length>0) {
                                  newel.setAttribute(
                                     'w:val',
                                     "en-US"
                                  );
                                  domForAdd[0].appendChild(newel);
                                }
                              }
                              if (txtDol[1].length>0) {
                                //перебрасываем оставшийся текст на следующий дом
                                let yNext=nodes[i+1].childNodes[0];
                                yNext.data=txtDol[1]+yNext.data;
                              }
                              tekVar='';
                            }
                        }
                        else {
                          if (tekVar.length===0) {
                            if (!(txtDol.length & 1 )) {
                              tekVar=dolCode+txtDol.pop();
                              y.data=txtDol.join(dolCode);
                            }
                            else {
                              y.data=txtDol.join(dolCode);
                            }
                          }
                          else {
                            tekVar+=txtDol.shift()+dolCode;
                            y.data=tekVar;
                            tekVar='';
                            if (txtDol.length  % 2 !== 0) {
                              y.data+=txtDol.join(dolCode);
                            }
                            else {
                              tekVar=txtDol.join(dolCode);
                            }
                            if (i===(nodes.length-1)) {
                              //если последний, то перебрасывать некуда, просто дописываем все
                              y.data+=tekVar;
                            }
                          }
                        }
                        //добавляем спец атрибут (неправильно преобразуется если после изменний пробел оказывается вконце (игнорируется)
                        if (y.data[y.data.length-1]===' ') {
                          //проверяем наличие спец атрибута
                          const spaseAttr=item.getAttribute('xml:space');
                          if ((spaseAttr===null) || (spaseAttr!=="preserve")) {
                              item.setAttribute('xml:space',"preserve");
                          }
                        }
                      }
                      else if (tekVar.length!==0) {
                          tekVar+=txt;
                          item.parentNode.parentNode.removeChild(item.parentNode);
                      }
                      //console.log('tekVar',tekVar);
                    }
                  }
                });

                //ищем все рисунки, чтобы сделать мапирование соответствия
                //тегов и реального расположения файлов в архиве
                const mapImg={};
                nodes = xpath.select("//*[local-name() = 'drawing']", doc);
                nodes.forEach((item,i) => {
                  const nameImgDom=item.getElementsByTagName('wp:docPr')
                                    .item(0);

                  const searcheTagImg=(attrNameIn)=>{
                    nameImg=nameImgDom.getAttribute(attrNameIn);
                    if (typeof nameImg==='string') {
                      if (/(\$)([A-Za-z0-9]{2,100})(\$)/.test(nameImg)) {
                        prTeg=true;
                      }
                    }
                  }

                  let nameImg,
                      prTeg=false;
                  searcheTagImg('title');
                  if (!prTeg) {
                      searcheTagImg('name');
                  }
                  if (prTeg) {
                    //console.log('nameImg',nameImg);
                    const attrKey=nameImg.substring(1).slice(0, -1).toUpperCase(),
                          imgId=item.getElementsByTagName('a:blip')
                                    .item(0)
                                    .getAttribute('r:embed');
                    mapImg[attrKey]=imgId;
                  }
                });
                //console.log('mapImg',mapImg);
                const map={data:new Set()};
                if (Object.keys(mapImg).length>0) {
                    map.imgs={};
                    //находим файл со ссылками
                    const pathLink=path.join('word','_rels','document.xml.rels');
                    for (let keyLink in zip.files) {
                      const keyColLink=getKeyCol(keyLink);
                      if (keyColLink===pathLink) {
                        const linkBuffer=await zip.files[keyLink].async("nodebuffer"),
                              docLink = new DOMParser().parseFromString(linkBuffer.toString('utf8'), 'text/xml');
                        for (let keyImg in mapImg) {
                          const oneLink=xpath.select1("//*[local-name() = 'Relationship'][@Id='"+mapImg[keyImg]+"']",docLink);
                          //console.log('oneLink',oneLink);
                          if (typeof oneLink!=='undefined') {
                            map.imgs[keyImg.toUpperCase()]=getKeyCol(oneLink.getAttribute('Target'));
                          }
                        }
                        break;
                      }
                    }
                    //console.log('map',map);
                }

                const serializer = new XMLSerializer();
                let writetofile = serializer.serializeToString(doc);
                //console.log(writetofile);
                //создаем файл маппинга для работы шаблонизатора на основе пользовательских тегов
                //приводим теги к верхнему регистру
                const matchs=writetofile.match(/(\$)([^\$]{2,100})(\$)/g),
                      cellMatchSuccess=[];
                if (matchs!==null) {
                    //console.log('matchs',matchs);
                    matchs.forEach((item,index) => {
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
                //console.log('matchs',matchs);
                if (cellMatchSuccess.length>0) {
                    cellMatchSuccess.forEach((item) => {
                      const attrKeyUp=item.toUpperCase(),
                            attrKey=attrKeyUp.substring(1).slice(0, -1),
                            indexT=attrKey.indexOf('.');
                      //console.log('attrKey',attrKey);
                      if (attrKeyUp!==item) {
                        writetofile=writetofile.split(item).join(attrKeyUp);
                      }
                      if (indexT>-1) {
                        //таблицы
                        let prOkT=true;
                        const countT=attrKey.split('.').length;
                        if (countT!=2) {
                            prOkT=false;
                        }
                        else {
                          if ((indexT===0) || (indexT===(attrKey.length-1))) {
                              prOkT=false;
                          }
                        }
                        if (!prOkT) {
                          if (!map.hasOwnProperty('tagsError')) {
                             map['tagsError']=new Set();
                          }
                          map['tagsError'].add(attrKey);
                        }
                        else {
                          const tabKey=attrKey.substring(0,indexT),
                                tabCol=attrKey.substring(indexT+1)
                          if (!map.hasOwnProperty('tabs')) {
                            map.tabs={};
                          }
                          if (!map.tabs.hasOwnProperty(tabKey)) {
                            map.tabs[tabKey]=new Set();
                          }
                          map.tabs[tabKey].add(tabCol);
                        }
                      }
                      else {
                        map.data.add(attrKey);
                      }
                    })
                    const pathMap = path.join(pathDocx,'docx.map');
                    //переводим Set (используется для уникальности) в Array
                    map.data=[...map.data];
                    if (map.hasOwnProperty('tabs')) {
                      for (let key in map.tabs) {
                          map.tabs[key]=[...map.tabs[key]];
                      }
                    }
                    if (map.hasOwnProperty('tagsError')) {
                       map['tagsError']=[...map['tagsError']];
                    }
                    //console.log('map',map);
                    fs.writeFileSync(pathMap, JSON.stringify(map));
                }
                fs.writeFileSync(pathFile, writetofile);
            }
            else {
              fs.writeFileSync(pathFile, nodebufferZ, 'binary');
            }
          }
          else {
              dirFile=dirFile.join(path.sep);
              fs.mkdirSync(dirFile, { recursive: true });
          }
      }
        return res.status(200).json({ result:'ok' });
      } catch (err) {
        console.error(err);
        return res.status(200).json({ result:'error' });
      }
    }
    else {
        return res.status(200).json({ result:'error body.data' });
    }
}

module.exports.post = post;
