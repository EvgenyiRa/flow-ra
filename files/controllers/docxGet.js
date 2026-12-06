const fs=require('fs'),
      path=require('path'),
      webServer=require('../config/web-server.js'),
      getFiles=require('../services/common.js').getFiles,
      resolveInStorage=require('../services/common.js').resolveInStorage,
      JSZip = require("jszip"),
      xpath = require('xpath'),
      DOMParser = require('xmldom').DOMParser,
      XMLSerializer = require( 'xmldom' ).XMLSerializer,
      lzString=require('lz-string');

async function post(req, res, next) {
      //console.log('req.body',req.body);
    try {
      /**/
      //каталог шаблона - только внутри хранилища (см. resolveInStorage)
      const pathDocx=resolveInStorage(req.body?.path);
      if (pathDocx===null) {
        return res.status(400).end();
      }
      const files=getFiles(pathDocx),
            zip = new JSZip();
      let rows,
          lzstring=false;
      if (typeof req.body['lzstring']==='boolean') {
        lzstring=req.body['lzstring']  
      }    
      if (req.body.hasOwnProperty('rows')) {
        if (lzstring) {
          rows=lzString.decompressFromUTF16(req.body.rows);
          rows=JSON.parse(rows);
        }
        else {
          rows=req.body.rows;
        }
      }

      const pathZipWordDoc=path.join('word','document.xml'),
            pathWordDoc=path.join(pathDocx,pathZipWordDoc);
      //файлы исключамые из цикла по всем файлам архива docx
      const disFiles=[pathZipWordDoc,'docx.map'];

      //отдельно обрабатываем сначала word/document.xml, т.к. при наличии рисунков
      //необходимо не добавлять лишний раз в архив файлы рисунков
      const setWordDoc=()=>{
        if (fs.existsSync(pathWordDoc)) {
          let fileVal=fs.readFileSync(pathWordDoc,'utf8');
          if (!!rows) {
            //приводим к верхнему регистру ключи, делаем корректным использование символа амперсанда
            const rowNew=[{}];
            for (let key in rows[0]) {
              let value=rows[0][key];
              if (typeof value==='string') {
                value=value.split('&').join('&amp;');  
              }
              rowNew[0][key.toUpperCase()]=value;
            }
            rows=rowNew;
          }
          //считываем маппинг, если файл существует
          const pathMap=path.join(pathDocx,'docx.map');
          let map;
          if (fs.existsSync(pathMap)) {
            map=JSON.parse(fs.readFileSync(pathMap,'utf8'));
            //удаляем лишние ключи, которые относятся к рисунку
            //обогащаем мапирование рисунков путями к файлам или base64
            if ((!!map) & (!!rows)) {
              if (map.hasOwnProperty('imgs')) {
                for (let keyImg in map.imgs) {
                  if (rows[0].hasOwnProperty(keyImg)) {
                    if (typeof rows[0][keyImg]==='string') {
                      rows[0][keyImg]=rows[0][keyImg].trim();
                      if (rows[0][keyImg].substring(0,5)==='data:') {
                        map.imgs[keyImg]={base64:rows[0][keyImg],path:map.imgs[keyImg]}
                      }
                      else if (rows[0][keyImg]!=='') {
                          map.imgs[keyImg]={pathR:rows[0][keyImg],path:map.imgs[keyImg]};
                      }
                      else {
                          map.imgs[keyImg]=undefined;
                      }
                    }
                    else {
                      map.imgs[keyImg]=undefined;
                    }
                    delete rows[0][keyImg];
                  }
                  else {
                    map.imgs[keyImg]=undefined;
                  }
                }
              }
            }
          }
          //меняем все переменные на данные из запроса
          //получаем массив ключей
          const dolCode=String.fromCharCode(36)
          //если существуют рисунки или табличная часть, то парсим как xml
          let doc,
              prSaveDoc=false;
          if ((!!req.body.tabs) || (!!req.body.images) || (!!map)) {
            doc = new DOMParser().parseFromString(fileVal, 'text/xml');
          }
          const searchTr=(nodeIn,localNameIn)=>{
            if (!!!localNameIn) {
              localNameIn='tr';
            }
            if (nodeIn.localName===localNameIn) {
              return nodeIn;
            }
            else {
                if (nodeIn.hasOwnProperty('parentNode')) {
                   return searchTr(nodeIn.parentNode);
                }
                else {
                    return false;
                }
            }
          }
          let tabsKeyTrue,
              tabsKey;
          //если существует табличная часть, то добавялем строки для таблиц
          if (!!req.body.tabs) {
            if (lzstring) {
              req.body.tabs=lzString.decompressFromUTF16(req.body.tabs);
              req.body.tabs=JSON.parse(req.body.tabs);
            }
            //const tNS='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
            //получаем ключи таблиц
            tabsKeyTrue=Object.keys(req.body.tabs),
            tabsKey=tabsKeyTrue.map((el)=>{return el.toUpperCase()});
          }
          if (!!doc) {
            let nodes = xpath.select("//*[local-name() = 'tbl']", doc),
                prSearchExist=false,
                tableDel=[];
            nodes.forEach((item,i) => {
              //ищем таблицы с "правильными" тегами для замены
              //let wTs=item.getElementsByTagNameNS(tNS, 't');
              let wTs=item.getElementsByTagName('w:t'),
                  i2;
              let prSearch=false;
              if (!!req.body.tabs) {
                for (i2 = 0; i2 < wTs.length; i2++) {
                  const y=wTs[i2].childNodes[0];
                  if (y.hasOwnProperty('data')) {
                    const txt=y.data;
                    for (var j = 0; j < tabsKey.length; j++) {
                      if (txt.indexOf(dolCode+tabsKey[j]+'.')>-1) {
                        prSearch=true;
                        prSearchExist=true;
                        break;
                      }
                    }
                  }
                  if (prSearch) {
                    break;
                  }
                }
              }
              if (prSearch) {
                //идем до тега строки
                let nodeTr=searchTr(wTs[i2]);
                const nodeTrClone=nodeTr.cloneNode(true);
                //создаем маппинг для быстрой замены и заодно меняем переменные на данные для первой строки
                const nodeMapReplace={},
                      //wTsMap=nodeTr.getElementsByTagNameNS(tNS, 't'),
                      wTsMap=nodeTr.getElementsByTagName('w:t'),
                      begKey=dolCode+tabsKey[j]+'.';
                if  (req.body.tabs[tabsKeyTrue[j]].length>0) {
                  for (var keyRowTab in req.body.tabs[tabsKeyTrue[j]][0]) {
                    for (var k = 0; k < wTsMap.length; k++) {
                      const y=wTsMap[k].childNodes[0],
                            txt=y.data,
                            keyOne=begKey+keyRowTab+dolCode;
                      if (txt.indexOf(keyOne)>-1) {
                          nodeMapReplace[keyRowTab]=k;
                          let value=req.body.tabs[tabsKeyTrue[j]][0][keyRowTab];
                          if (typeof value==='string') {
                            value=value.split('&').join('&amp;');  
                          }
                          y.data=txt.split(keyOne).join(value);
                          break;
                      }
                    }
                  }
                  //вставляем остальные строки
                  for (var k = 1; k < req.body.tabs[tabsKeyTrue[j]].length; k++) {
                    const oneStr=req.body.tabs[tabsKeyTrue[j]][k],
                          nodeTrCloneOne=nodeTrClone.cloneNode(true),
                          //wTsTr=nodeTrCloneOne.getElementsByTagNameNS(tNS, 't')
                          wTsTr=nodeTrCloneOne.getElementsByTagName('w:t');
                    for (var col in oneStr) {
                      if (typeof nodeMapReplace[col]!=='undefined') {
                        const y=wTsTr[nodeMapReplace[col]].childNodes[0],
                              txt=y.data,
                              keyOne=begKey+col+dolCode;
                        let value=oneStr[col];
                        if (typeof value==='string') {
                          value=value.split('&').join('&amp;');  
                        }      
                        y.data=txt.split(keyOne).join(value);
                      }
                    }
                    item.appendChild(nodeTrCloneOne);
                  }
                }
                else {
                  item.parentNode.removeChild(item);
                }
              }
              else {
                //если это таблица первого уровня, то ищем все одиночные теги и рисунки:
                //если они есть и все они пусты, то удаляем таблицу
                const tabP=searchTr(item.parentNode,'tbl');
                if (!!!tabP) {
                    let prDel=true,
                        prExistTeg=false;

                    const checkAttr=(itemIn)=>{
                      const attrKeyUp=itemIn.substring(1).slice(0, -1);
                      let prOk=true;
                      if (!!rows) {
                        if ((rows[0][attrKeyUp]===null) || (typeof rows[0][attrKeyUp]==='undefined')) {
                            prOk=false;
                            //проверряем наличие в тегах рисунков
                            if (!!map) {
                              if (map.hasOwnProperty('imgs')) {
                                if (typeof map.imgs[attrKeyUp]!=='undefined') {
                                    prOk=true;
                                }
                              }
                            }
                        }
                        else {
                          const typeKey=typeof rows[0][attrKeyUp];
                          if (typeKey==='string') {
                            if (rows[0][attrKeyUp].trim()==='') {
                               prOk=false;
                            }
                          }
                        }
                      }
                      else {
                          prOk=false;
                      }
                      return prOk;
                    };

                    for (let i2 = 0; i2 < wTs.length; i2++) {
                      const y=wTs[i2].childNodes[0];
                      if (y.hasOwnProperty('data')) {
                        const matchs=y.data.match(/(\$)([A-Z0-9_]{2,100})(\$)/g);
                        if (matchs!==null) {
                          prExistTeg=true;
                          for (let item2 of matchs) {
                            if (checkAttr(item2)) {
                              prDel=false;
                              break;
                            }
                          }
                          if (!prDel) {
                              break;
                          }
                        }
                      }
                    }
                    if (prDel) {
                      //ищем рисунки
                      const imgs=item.getElementsByTagName('wp:docPr');
                      if (imgs.length>0) {
                        for (let i3 = 0; i3 < imgs.length; i3++) {
                          const oneNode=imgs.item(i3);

                          const searcheTagImg=(attrNameIn)=>{
                            nameImg=oneNode.getAttribute(attrNameIn);
                            if (typeof nameImg==='string') {
                              if (/(\$)([A-Za-z0-9]{2,100})(\$)/.test(nameImg)) {
                                prExistTeg=true;
                              }
                            }
                          }

                          let nameImg;
                          searcheTagImg('title');
                          if (!prExistTeg) {
                            searcheTagImg('name');
                          }
                          if (prExistTeg) {
                              if (checkAttr(nameImg)) {
                                prDel=false;
                                break;
                              }
                          }
                        }
                      }
                    }
                    if ((prDel) & (prExistTeg)) {
                      prSaveDoc=true;
                      tableDel.push(item);
                    }
                }
              }
            });
            for (let item of tableDel) {
                item.parentNode.removeChild(item);
            }
            if (prSearchExist) {
              prSaveDoc=true;
            }
          }
          if (!!req.body.images) {
            //let nodes = xpath.select("//*[local-name() = 'pic']", doc);
            const pathImgAll=path.join('word','media');
            for (var i = 0; i < req.body.images.length; i++) {
              let oneImg=req.body.images[i];
              //если тип 'path', то ищем файл
              const pathImgZip=path.join(pathImgAll,oneImg.name);
              disFiles.push(pathImgZip);
              if (oneImg.type==='path') {
                const pathImgR=resolveInStorage((!!oneImg.value_fdb)?rows[0][oneImg.value_fdb]:oneImg.value);
                if ((pathImgR!==null) && (fs.existsSync(pathImgR))) {
                    zip.file(pathImgZip, fs.readFileSync(pathImgR));
                }
                else {
                    console.log('Не найден рисунок ',pathImgR);
                }
              }
              else if (oneImg.type==='base64') {
                  zip.file(pathImgZip, (!!oneImg.value_fdb)?rows[0][oneImg.value_fdb]:oneImg.value, {base64: true});
              }
              else {
                  console.log('Ошибка передачи параметров для рисунков');
              }
            }
          }
          //console.log('map.imgs',map.imgs);
          if ((!!map) & (!!rows)) {
            if (map.hasOwnProperty('imgs')) {
                for (let keyImg in map.imgs) {
                  if (typeof map.imgs[keyImg]==='object') {
                    //если запрос ничего не вернул, то нет обогащенных данных
                    const pathImgZip=path.join('word',map.imgs[keyImg].path);
                    disFiles.push(pathImgZip);
                    if (map.imgs[keyImg].hasOwnProperty('pathR')) {
                      const pathImgR=resolveInStorage(map.imgs[keyImg].pathR);
                      if ((pathImgR!==null) && (fs.existsSync(pathImgR))) {
                          zip.file(pathImgZip, fs.readFileSync(pathImgR));
                          //console.log(pathImgZip);
                      }
                      else {
                          console.log('Не найден рисунок ',pathImgR);
                      }
                    }
                    else if (map.imgs[keyImg].hasOwnProperty('base64')) {
                        const tBase64=map.imgs[keyImg].base64.indexOf(':');
                        zip.file(pathImgZip, map.imgs[keyImg].base64.substring(tBase64+1), {base64: true});
                    }
                  }
                  else {
                    //ищем тег рисунка, удаляем
                    let xStr=`//*[local-name() = 'docPr'][@name="${dolCode+keyImg+dolCode}"]/ancestor::*[local-name() = 'drawing'] | `+
                             `//*[local-name() = 'docPr'][@title="${dolCode+keyImg+dolCode}"]/ancestor::*[local-name() = 'drawing']`;
                    nodes = xpath.select(xStr, doc);
                    if (nodes.length>0) {
                      nodes.forEach((item,i) => {
                        item.parentNode.removeChild(item);
                      });
                      prSaveDoc=true;
                    }
                  }
                }
            }
          }
          if (prSaveDoc) {
            const serializer = new XMLSerializer();
            fileVal = serializer.serializeToString(doc);
          }
          if (!!rows) {
            const keySort = Object.keys(rows[0]);
            keySort.forEach((item2) => {
                fileVal=fileVal.split(dolCode+item2+dolCode)
                               .join(rows[0][item2]);
            });
          }
          zip.file(pathZipWordDoc, fileVal);
        }
        else {
            console.log('Главный файл (word/document.xml) не найден');
        }
      }
      setWordDoc();
      for (var i0 = 0; i0 < files.length; i0++) {
          const item=files[i0],
                pathZip=item.split(pathDocx+path.sep);
          let fileVal=fs.readFileSync(item);
          if (disFiles.indexOf(pathZip[1])<0) {
            zip.file(pathZip[1], fileVal);
          }
      };
      //
      const data = await zip.generateAsync({ type:'base64', compression: 'DEFLATE' });
      return res.status(200).json({ base64:data });

  } catch (err) {
    console.error(err);
    return res.status(200).json({ base64:'error' });
  }

}

module.exports.post = post;
