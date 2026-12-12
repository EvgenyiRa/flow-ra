import React from 'react';
import Button from 'react-bootstrap/Button';
import AlertPlus from './AlertPlus';
import {getParamForAPI,getParamDiff,secondstotime,getCursorPosition} from '../system.js';
import {apiStr,waitApiMethod} from '../ws.js';
import {tx,txs,hasKey} from '../i18n.js';

import addImg from '../img/add.png';
import editImg from '../img/edit.png';
import deleteImg from '../img/rep_del.png';
import actionsImg from '../img/actions.png';
import grafTabImg from '../img/graf_tab.png';

import $ from 'jquery'

//HTML таблицы с сервера (backend_l2 forApi/getOlap.js) содержит ключи messages.js: подписи столбцов/показателей (olap.*),
//значения показателей из БД (db.*, например права) и подсказки сортировки (title="olap.*") - переводим шапку и пустую таблицу
const trOlapText=(el)=>{
  const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
  let node;
  while ((node=walker.nextNode())) {
    const s=node.nodeValue.trim();
    if (((s.startsWith('olap.')) || (s.startsWith('db.'))) && (hasKey(s))) {
      node.nodeValue=node.nodeValue.replace(s,tx(s));
    }
  }
}
const translateOlapHtml=($root)=>{
  $root.find('[title^="olap."]').each(function() {
    this.setAttribute('title',tx(this.getAttribute('title')));
  });
  $root.find('tr').each(function() {
    if ((this.classList.contains('tr_name_col')) || (this.classList.contains('tr_pok')) || (this.cells.length===1)) {
      trOlapText(this);
    }
  });
}

//постраничная подгрузка: максимум строк за запрос (как olapPageSizeMax в l2 forApi/getOlap.js)
//и расстояние до низа области прокрутки, с которого подгружается следующая страница
const olapPageSizeMax=10000,
      olapLoadMoreGapPx=150;

class TableOLAP extends React.Component {
    constructor(props) {
        super(props);
        this.getDataAPI = this.getDataAPI.bind(this);
        this.onScrollTable = this.onScrollTable.bind(this);
        this.onResize = this.onResize.bind(this);
        //события Drag and Drop
        this.dragStart = this.dragStart.bind(this);
        this.dragEnter = this.dragEnter.bind(this);
        this.dragOver = this.dragOver.bind(this);
        this.dragDrop = this.dragDrop.bind(this);
        //cобытие вызова 3Д-графика
        this.getGraf = this.getGraf.bind(this);
        this.getVoidDel = this.getVoidDel.bind(this);
        this.getStrgrouping = this.getStrgrouping.bind(this);
        //получение данных о строке и показателях для выбранного value (при наличии в str и pol блоков div с классами visible/unvisible происходит более детальное получение инфы)
        this.getDataByVal=this.getDataByVal.bind(this);     
        this.state = {
          items: '',
          itemsStrgrouping:undefined,
          $itemsStrgrouping:undefined,
          $itemsStrgroupingBeg:undefined,
          selectRow:[],
          selectTd:[],
          tabname:undefined,
          countall:undefined,
          data:{},
          strgrouping:(!!this.props.obj.strgrouping)?this.props.obj.strgrouping:{apply:false},
          itogAll:(!!this.props.obj.itogAll)?this.props.obj.itogAll:{apply:false},
          prRun:false,
          //html для отрисовки при постраничной подгрузке: следующие страницы дописываются в DOM напрямую (и в items),
          //иначе React заново выставил бы innerHTML и сбросил изменения в уже загруженных строках (чекбоксы и т.п.)
          itemsBase:'',
          //загружено страниц (по pageSize), всего строк таблицы, загружено строк
          page:0,
          rowsTotal:undefined,
          rowsLoaded:0,
          //серверная сортировка по полю строк {SYSNAME,DESC} (только при постраничной подгрузке)
          sortStr:undefined,
          loadingMore:false
        };

        //постраничная подгрузка: obj.pageSize - строк (уникальных комбинаций полей строк) на странице, нет/0 - все данные сразу.
        //При подгрузке не применяются voidDel/strgrouping/itogAll (считались бы только по загруженной части)
        this.pageSize=((Number.isInteger(this.props.obj.pageSize)) && (this.props.obj.pageSize>0))?this.props.obj.pageSize:0;
        //закреплённая шапка (по умолчанию включена, obj.stickyHead:false - выключить) и высота области прокрутки таблицы
        this.stickyHead=(this.props.obj.stickyHead!==false);
        this.maxHeight=(typeof this.props.obj.maxHeight==='string')?this.props.obj.maxHeight:'70vh';
        this.refScroll=React.createRef();
        this.refTable=React.createRef();
        //ключ <table>: меняется при каждой полной загрузке - DOM таблицы создаётся заново
        this.tableKey=0;
        //полная перезагрузка, запрошенная во время выполнения другого запроса
        this.queuedLoad=undefined;
        this.resizeRaf=0;

        //переменная отображения графика
        this.graf=false;
        if (typeof this.props.obj.graf==='boolean') {
            this.graf=this.props.obj.graf
        }

        this.voidDel=false;
        if (typeof this.props.obj.voidDel==='boolean') {
          this.voidDel=this.props.obj.voidDel
        }

        //Cоздаем панель действий если есть подходящие элементы
        const escHtml=(v)=>String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
        this.panel=$(document.createDocumentFragment());
        let thisV=this;
        const panelIdEsc=escHtml(thisV.props.obj.id);
        if ((!!thisV.props.obj.addRow) || (!!thisV.props.obj.deleteRow) || (!!thisV.props.obj.dopAction) || (!!thisV.props.obj.editRow) || (thisV.graf)){
          let b_tab=this.panel;
          $(b_tab).prepend('<ul class="ul_cons top-level" style="margin:0.3em 0 0.3em 0;padding: 0;">');
          var ul_v=$(b_tab).find('ul.ul_cons.top-level');          
          if (!!thisV.props.obj.addRow) {
              $(ul_v).append(`<li id="${panelIdEsc}" class="li_cons li_cons_top tableDBaddRow" style="background: none;">
                                  <a id="${panelIdEsc}" title="${escHtml((typeof thisV.props.obj.addTitle==='string')?thisV.props.obj.addTitle:tx('table.addRow'))}" class="tableDBaddRow">
                                      <img src="`+addImg+`" style="height:1.8em;width:auto;">
                                  </a>
                              </li>`);
          }
          if (!!thisV.props.obj.editRow) {
              $(ul_v).append(`<li id="${panelIdEsc}" class="li_cons li_cons_top tableDBeditRow" style="background: none;">
                                  <a id="${panelIdEsc}" title="${escHtml((typeof thisV.props.obj.editTitle==='string')?thisV.props.obj.editTitle:tx('table.editRow'))}" class="tableDBeditRow">
                                      <img src="`+editImg+`" style="height:1.8em;width:auto;">
                                  </a>
                              </li>`);
          }
          if (!!thisV.props.obj.deleteRow) {
              $(ul_v).append(`<li id="${panelIdEsc}" class="li_cons li_cons_top tableDBdeleteRow" style="background: none;">
                                  <a id="${panelIdEsc}" title="${escHtml((typeof thisV.props.obj.deleteTitle==='string')?thisV.props.obj.deleteTitle:tx('table.deleteRow'))}" class="tableDBdeleteRow">
                                      <img src="`+deleteImg+`" style="height:1.8em;width:auto;">
                                  </a>
                              </li>`);
          }
          if (!!thisV.props.obj.dopAction) {
              $(ul_v).append(`<li id="${panelIdEsc}" class="li_cons li_cons_top tableDBdopActionBlok" style="background: none;">
                                <img src="`+actionsImg+`" style="height:1.8em;width:auto;" title="${escHtml(tx('table.moreActions'))}">
                                <ul class="tableDBdopAction ul_cons second-level"></ul>
                              </li>`);

              var ul_sl=$(ul_v).find('ul.tableDBdopAction.ul_cons.second-level');
              thisV.props.obj.dopAction.forEach((item) => {
                const itemIdEsc=escHtml(item.id);
                $(ul_sl).append(`<li class="li_cons tableDBdopAction" id="${itemIdEsc}">
                                    <a id="${itemIdEsc}">${escHtml(item.label)}</a>
                                 </li>`);
              })
          }
          //график
          if (thisV.graf) {
              $(ul_v).append(`<li id="${panelIdEsc}" class="li_cons li_cons_top table_graf" style="background: none;">
                                  <a id="${panelIdEsc}" title="${escHtml(tx('olap.graph3d'))}" class="tableDBaddRow">
                                      <img src="`+grafTabImg+`" style="height:2.1em;width:auto;margin:0 0 0.3em 0;">
                                  </a>
                              </li>`);
          }
        }

        this.pr_tableDBdopAction_vis=false;
        this.ul_oda=undefined;

       //создаем список незадействованных полей
       this.getUlTabPol=() => {
         const polIdEsc=escHtml(props.obj.id);
         let res='<div style="position:relative">'+
                      '<a class="TabOLAPPol" id="'+polIdEsc+'" draggable="true">'+escHtml(tx('olap.fields'))+'&#9660;</a>'+
                      '<ul class="tableOLAP dbl-border" id="'+polIdEsc+'">';
         if ((this.state.data.hasOwnProperty('tab_pol')) && (Array.isArray(this.state.data['tab_pol'])) && (this.state.data.tab_pol.length>0)) {
           this.state.data.tab_pol.forEach((item) => {
             const sysEsc=escHtml(item.SYSNAME);
             res+='<li id="'+sysEsc+'" draggable="true" class="tab_pol liTableOLAP"><a id="'+sysEsc+'">'+escHtml(txs(item.NAME))+'</a></li>';
           });
         }
         else {
            res+='<li id="null"><a>'+escHtml(tx('olap.noFields'))+'</a></li>';
         }
         res+='</ul></div>';
         return res;
      }

      thisV.prPanelMove=false;

      this.refAlertPlus=React.createRef();
    }

    getGraf() {
      const newWin = window.open('/three/graf.html', tx('olap.graphWin'));
      let itemsClone=$(this.state.items).clone();
      if (!!this.props.obj.grafFilter) {
          itemsClone=this.props.obj.grafFilter(itemsClone,this.state.$itemsStrgrouping,this.state.$itemsStrgroupingBeg);
      }
      if (newWin) {
        newWin.tableHtml=itemsClone;
      }
    }

    getVoidDel() {
      const tbodyL=$(this.state.items),
            trPok=$(tbodyL).find('tr.tr_pok:not(.null)');
      if ($(trPok).length>0) {
        const emptyIndexes = [],
              trTab=$(tbodyL).find('tr.tr_tab'),
              trNameCol=$(tbodyL).find('tr.tr_name_col'),
              dopIndex=$(trNameCol).find('td.td_str_name').length;
        $(trTab).first().find('td.td_val_val').each(function(index,elem) {
          if ($(elem).is('#null')) {
            let prDel=true;
            const elemIndex=$(elem).index();
            $(trTab).find(`td:eq(${elemIndex})`).each(function(index2,elem2) {
              if (!$(elem2).is('#null')) {
                prDel=false;
                return false;  
              }
            });
            if (prDel) {
              emptyIndexes.push(elemIndex);  
            }  
          }
        });
        // Удаление пустых столбцов и изменение количества столбцов в строках заголовков
        /*$(trPok).last().find("td").each(function(index,elem) {
          console.log($(elem));
          console.log($(elem).index());
        });*/  
        $.each(emptyIndexes.reverse(), function(i, index) {
          $(trNameCol).find("td").eq(index).remove();
          $(trPok).last().find(`td:eq(${index-dopIndex})`).remove();
        });
        $(trTab).each(function() {
          const row=$(this);
          $.each(emptyIndexes, function(i, index) {
            $(row).find(`td:eq(${index})`).remove();
          });
        });
        $(trPok).each(function() {
          const tr=$(this);
          //var tr = $(this);
          $.each(emptyIndexes, function(i, index) {
            var td = tr.find("td").filter(function() {
              var colIndex = $(this).index()+dopIndex;
              //суммируем колспаны ячеек до
              var colspan = (+$(this).attr("colspan")) || 1;
              //суммируем колспаны ячеек до              
              const tdBefore=$(tr.find(`td:lt(${$(this).index()})`));
              $(tdBefore).each(function(i, index) {
                colspan+=parseInt($(this).attr("colspan") || 1)-1;
              });
              return index >= colIndex && index < (colIndex + colspan);
            });
            var colspan = parseInt($(td).first().attr("colspan") || 1);
            if (colspan > 1) {
              $(td).first().attr("colspan", colspan - 1);
            }
          });
        });
        this.setState({items:tbodyL[0].outerHTML});
      }        
    }

    getStrgrouping() {
      const thisV=this;
      if ((thisV.state.strgrouping.apply) || (thisV.state.itogAll.apply)) {
          if (typeof thisV.state.strgrouping.wrap!=='boolean') {
              thisV.state.strgrouping.wrap=true;
          }
          //объединяем повторяющиеся строки, добавляем атрибуты для анимации сворачивания строк, считаем итоги и подытоги, да, все в одном цикле, производительность!
          //test
          let tbodyL=$(this.state.items),
              //b_tab=$(".divForTableOLAP[id='"+thisV.props.obj.id+"']"), //test
              //tbodyL=$(b_tab).find('table.tableOLAP tbody'),
              tabTr=$(tbodyL).find('tr.tr_tab');
          //текущая сохраненная строка
          let tekTr=$(tabTr).first();
          //объект для сравнения
          let tabTrFirstTd=$(tekTr).find('td.td_str_val');
          //первый подытог: необходимо для опции сворачивания/группировки
          let firstSubItogID;
          if (thisV.state.strgrouping.wrap) {
            for (var i = 0; i < tabTrFirstTd.length; i++) {
              if (!!thisV.state.strgrouping.onSubItog[tabTrFirstTd[i].id]) {
                  firstSubItogID=tabTrFirstTd[i].id;
                  break;
              }
            }
          }
          //запоминаем координаты по оси x, чтобы корректно отслеживать смену наименований
          let tabTrFirstTdMass=[];
          $(tabTrFirstTd).each(function(i,elem) {
              tabTrFirstTdMass.push(elem);
          });
          //формируем строку для нахождения ID у ячейки без id (такие ячейки возникают на строне бэкенда при заполнении пустот)
          const indexRow=[];
          $(tekTr).prev().find('td.td_val_name').each(function(i,elem) {
            indexRow[i]=elem.id;
          });
          function initOneSubItog(trInit) {
            const res=[];
            $(trInit).find('td.td_val_val').each(function(i,elem) {
               let resultInit=$(elem).text().trim();
               if (resultInit==='') {
                  resultInit=0;
               }
               else {
                  resultInit=parseFloat(resultInit.replace(',','.'));
                  if (isNaN(resultInit)) {
                      resultInit=0;
                  }
               }
               res.push({valID:indexRow[i],value:resultInit});
            });
            return res;
          }
          //заготовка для подытоговых и итоговой строк
          const trItogBlank=$(tekTr).clone();
          $(trItogBlank).find('td').each(function(i,elem) {
              $(elem).html('');
          });
          //устанавливаем ID, т.к. могут встречаться ячейки с неустановленным ID (возникают на стороне бэкенда при заполнении пустот)
          $(trItogBlank).find('td.td_val_val').each(function(i,elem) {
            $(elem).attr('id',indexRow[i]);
          });
          if (thisV.state.strgrouping.apply) {
            if (!!thisV.state.strgrouping.onSubItog) {
              //инициализируем подсчет подытогов
              //формируем заготовки для подытоговых строк
              for (let propIn in thisV.state.strgrouping.onSubItog) {
                thisV.state.strgrouping.onSubItog[propIn].res=initOneSubItog(tekTr);
                thisV.state.strgrouping.onSubItog[propIn].count=1;
                const trItogBlankOne=$(trItogBlank).clone();
                let prBeforeIDTd=true,
                    colspanTrTek=0;
                $(trItogBlankOne).find('td.td_str_val').each(function(i,elem) {
                    if (prBeforeIDTd) {
                      if (elem.id!==propIn) {
                        $(elem).attr('colspan',++colspanTrTek);
                        $(elem).remove();
                      }
                      else {
                          prBeforeIDTd=false;
                          colspanTrTek=1;
                      }
                    }
                    else {
                      $(elem).prev().attr('colspan',++colspanTrTek)
                      $(elem).remove();
                    }
                });
                $(trItogBlankOne).attr('pritog','').attr('itogid',propIn);
                thisV.state.strgrouping.onSubItog[propIn].itogBlankInit=trItogBlankOne;
              };
            }
          }
          const resItogAll={itogBlank:$(trItogBlank).clone().attr('pritog',''),res:[],count:0};
          if (thisV.state.itogAll.apply) {
              //подготавливаем шаблон
              const tdStrVal=$(resItogAll.itogBlank).find('td.td_str_val'),
                    tekTdItog=$(tdStrVal).first();
              $(tekTdItog).attr('colspan',tdStrVal.length);
              for (var ir = (tdStrVal.length-1); ir >0; ir--) {
                $(tdStrVal[ir]).remove();
              }

              //инициализируем подсчет общих итогов
              $(tekTr).find('td.td_val_val').each(function(i,elem) {
                 let resultInit=$(elem).text().trim();
                 if (resultInit==='') {
                    resultInit=0;
                 }
                 else {
                    resultInit=parseFloat(resultInit.replace(',','.'));
                    if (isNaN(resultInit)) {
                        resultInit=0;
                    }
                 }
                 resItogAll.res.push({valID:indexRow[i],value:resultInit});
                 resItogAll.count=1;
              });
          }

          let nameRowspan;
          if (thisV.state.strgrouping.wrap) {
            nameRowspan='rowspancalc';
          }
          else {
              nameRowspan='rowspan';
          }
          function calcSubItogOne(i3,itogID,tr,prLast,prevEl) {
            //вычисление одного подытога
            const thisItog=thisV.state.strgrouping.onSubItog[itogID];
            function calcSubItogDefault(itogID,thisItog) {
              //заполняем заготовку
              const itogBlank=$(thisItog.itogBlank);
              const tekTdItog=$(itogBlank).find('td.td_str_val[id="'+itogID+'"]');
              let styleC=getComputedStyle(tekTdItog[0]);
              $(tekTdItog).html((!!thisV.state.strgrouping.onSubItog[itogID].label)?thisV.state.strgrouping.onSubItog[itogID].label:tx('olap.subtotal'))
                          .css({'font-size':String(parseFloat(styleC.fontSize)+1)+'px','font-weight':800});
              const tekTdValItog=$(itogBlank).find('td.td_val_val');
              styleC=getComputedStyle($(tekTdValItog).first()[0]);
              const styleTdValC={'font-size':String(parseFloat(styleC.fontSize)+1)+'px','font-weight':800};
              if (!!thisV.state.strgrouping.onSubItog[itogID].format) {
                $(itogBlank).find('td.td_val_val').each(function(i,elem) {
                  $(elem).html(thisV.state.strgrouping.onSubItog[itogID].format(thisItog.res[i].value));
                  $(elem).css(styleTdValC);
                });
              }
              else {
                $(itogBlank).find('td.td_val_val').each(function(i,elem) {
                  $(elem).html(thisItog.res[i].value);
                  $(elem).css(styleTdValC);
                });
              }
              return itogBlank;
            }

            thisItog.itogBlank=$(thisItog.itogBlankInit).clone();
            let itogBlankCalc;
            if (!!thisItog.callback) {
              itogBlankCalc=thisItog.callback(itogID,thisItog,thisV);
            }
            else {
              //действия по-умолчанию для подытоговой строки
              itogBlankCalc=calcSubItogDefault(itogID,thisItog);
            }

            //
            let trPrev;
            if (!prLast) {
              trPrev=$(tr).prev();
            }
            else {
              trPrev=$(tr);
            }
            $(trPrev).after(itogBlankCalc);
            if (thisV.state.strgrouping.wrap) {
                const trNext=$(trPrev).next();
                $(trNext).hide();
                if (firstSubItogID===itogID) {
                  //при первой отрисовке необходимо отображать подытоги только для первого элемента из массива подытогов
                  const tekTr=$(prevEl).closest('tr'),
                        tekTrIndex=$(tekTr).index();
                  //thisV.setOneGroupe(itogID,tekTr,0,itogID,prevEl); не подходит, слишком много отличий,
                  //плюс здесь можно использовать более производительный алгоритм засчет tabTrFirstTdMass

                  $(tekTr).show();

                  //необходимо запомнить текущие подходящие ячейки, если они находятся на одной строке с обрабатываемой в текущий момент,
                  //т.к. при перереисовке ячейки поменяются и станут не актуальными, надо будет актуализировать
                  const tabTrFirstTdMassNew={};
                  tabTrFirstTdMass.forEach((item7,i7) => {
                      if ($(item7).closest('tr').index()===tekTrIndex) {
                          tabTrFirstTdMassNew[i7]=item7;
                      }
                  });


                  if ($(trNext).length>0) {
                    const trPrevClone=$(tekTr).clone(),
                          trPrevCloneTd=$(trPrevClone).find('td.td_str_val'),
                          endPrepend=$(tekTr).find('td.td_str_val[id="'+itogID+'"]').index();
                    $(tekTr).html(trNext[0].innerHTML);
                    let tekTrTdStrVal=$(tekTr).find('td.td_str_val');
                    $(tekTrTdStrVal).filter('#'+itogID)
                                    .html('<a class="unwrapTrOLAP" id="'+itogID+'" title="'+tx('olap.expand')+'">&#9658;</a>'+$(trPrevCloneTd).filter('#'+itogID)[0].innerHTML)
                                    .attr('colspan',(tabTrFirstTdMass.length-i3));
                    for (var j = (endPrepend-1); j >=0; j--) {
                      $(tekTr).prepend($(trPrevCloneTd[j]).clone());
                    }
                    $(trNext).html(trPrevClone[0].innerHTML);
                    //восстанавливаем актуальные ячейки
                    tekTrTdStrVal=$(tekTr).find('td.td_str_val');
                    for (var prop in tabTrFirstTdMassNew) {
                        tabTrFirstTdMass[prop]=$(tekTrTdStrVal).filter('#'+tabTrFirstTdMassNew[prop].id)[0];
                    }
                  }

                  //необходимо всем идущим до этого объединениям, лежащим не на текущей строке, увеличить rowspan на единицу
                  for (var i4 = (i3-1); i4>=0; i4--) {
                    if (!!!tabTrFirstTdMassNew[i4]) {
                      let dopRowspan;
                      dopRowspan=+$(tabTrFirstTdMass[i4]).attr('rowspan');
                      if (isNaN(dopRowspan)) {
                          dopRowspan=1;
                      }
                      $(tabTrFirstTdMass[i4]).attr('rowspan',++dopRowspan);
                    }
                  }

                }
            }

            thisItog.res=initOneSubItog(tr);
            thisV.state.strgrouping.onSubItog[itogID]=thisItog;

            //необходимо всем идущим до этого объединениям увеличить rowspan на единицу, если сворачиваем, то просто считает на спец.атрибуте
            for (let i4 = (i3-1); i4>=0; i4--) {
              let dopRowspan;
              dopRowspan=+$(tabTrFirstTdMass[i4]).attr(nameRowspan);
              if (isNaN(dopRowspan)) {
                  dopRowspan=1;
              }
              $(tabTrFirstTdMass[i4]).attr(nameRowspan,++dopRowspan);
            }
          }

          $(tabTr).filter(':not(:first)').each(function(i,elem) {
              if (!!!$(elem).attr('pritog')) {
                if (thisV.state.itogAll.apply) {
                  ++resItogAll.count;
                  $(elem).find('td.td_val_val').each(function(i4,elem4) {
                      const tdID=indexRow[i4];
                      let resOne=$(elem4).text().trim();
                      if (resOne==='') {
                          resOne=0;
                      }
                      else {
                        resOne=parseFloat(resOne.replace(',','.'));
                        if (isNaN(resOne)) {
                            resOne=0;
                        }
                      }

                      let prExistCalc=false;
                      if (!!thisV.state.itogAll.onCalc) {
                        if (!!thisV.state.itogAll.onCalc[tdID]) {
                          if (!!thisV.state.itogAll.onCalc[tdID].callback) {
                             prExistCalc=true;
                             resOne=thisV.state.itogAll.onCalc[tdID].callback(resItogAll.res[i4].value,resOne);
                          }
                        }
                      }
                      if (!prExistCalc) {
                          //по-молчанию суммируем
                          if (!!resItogAll.res[i4]) {
                            resOne=resOne+resItogAll.res[i4].value;
                          }
                      }
                      if (!!resItogAll.res[i4]) {
                        resItogAll.res[i4].value=resOne;
                      }
                  });
                }
                if (thisV.state.strgrouping.apply) {
                  const tdStrVal=$(elem).find('td.td_str_val');
                  //считаем в обратном порядке для корректности алгоритма (правильное проставление rowspan у строк)
                  for (var i2 = (tdStrVal.length-1); i2>=0 ; i2--) {
                    const elem2=tdStrVal[i2];
                    if (elem2.parentNode!==null) {
                        const elem3=tabTrFirstTdMass[i2],
                              i3=i2;
                        if ($(elem3).text().trim()===$(elem2).text().trim()) {
                            if (thisV.state.strgrouping.wrap) {
                                $(elem).hide();
                            }

                            let prSubItog=false;
                            if (!!thisV.state.strgrouping.onSubItog) {
                                if (!!thisV.state.strgrouping.onSubItog[elem3.id]) {
                                  prSubItog=true;
                                }
                            }

                            let prOk=true;
                            //проверяем происходит ли смена строк для столбцов рангами выше
                            for (var i4 = i3-1; i4>=0 ; i4--) {
                              const elem4=tdStrVal[i4];
                              if (elem4.parentNode!==null) {
                                const elem5=tabTrFirstTdMass[i4];
                                if ($(elem4).text().trim()!==$(elem5).text().trim()) {
                                  prOk=false;
                                  if (!prSubItog) {
                                    //актуализируем элементы сравнения, если это не подытог (для этого случая обработка ниже)
                                    tabTrFirstTdMass[i3]=elem2;
                                  }
                                  break;
                                }
                              }
                            }

                            if (prOk) {
                              //если не происходит, то наращиваеем rowspan
                              let prevRowspan=+$(elem3).attr(nameRowspan);
                              if (isNaN(prevRowspan)) {
                                  prevRowspan=1;
                              }
                              $(elem3).attr(nameRowspan,(++prevRowspan));
                              $(elem2).remove();
                            }

                            if (prSubItog) {
                                ++thisV.state.strgrouping.onSubItog[elem3.id].count;
                                $(elem).find('td.td_val_val').each(function(i4,elem4) {
                                    const tdID=indexRow[i4];
                                    let resOne=$(elem4).text().trim();
                                    if (resOne==='') {
                                        resOne=0;
                                    }
                                    else {
                                      resOne=parseFloat(resOne.replace(',','.'));
                                      if (isNaN(resOne)) {
                                          resOne=0;
                                      }
                                    }

                                    let prExistCalc=false;
                                    if (!!thisV.state.strgrouping.onCalc) {
                                      if (!!thisV.state.strgrouping.onCalc[tdID]) {
                                        if (!!thisV.state.strgrouping.onCalc[tdID].callback) {
                                           prExistCalc=true;
                                           resOne=thisV.state.strgrouping.onCalc[tdID].callback(thisV.state.strgrouping.onSubItog[elem3.id].res[i4].value,resOne);
                                        }
                                      }
                                    }
                                    if (!prExistCalc) {
                                        //по-молчанию суммируем
                                        resOne=resOne+thisV.state.strgrouping.onSubItog[elem3.id].res[i4].value;
                                    }
                                    thisV.state.strgrouping.onSubItog[elem3.id].res[i4].value=resOne;
                                })
                            }

                            if ((!prOk) & (prSubItog)) {
                              //если текущий столбец подытоговый, а выше по рангу произошла смена строки, то выводим подытог
                              const prevEl=tabTrFirstTdMass[i3];
                              tabTrFirstTdMass[i3]=elem2;
                              calcSubItogOne(i3,elem2.id,elem,false,prevEl);
                            }
                        }
                        else {
                            const prevEl=tabTrFirstTdMass[i3];
                            tabTrFirstTdMass[i3]=elem2;
                            if (!!thisV.state.strgrouping.onSubItog) {
                              //действия с подытогами
                              if (!!thisV.state.strgrouping.onSubItog[elem2.id]) {
                                  calcSubItogOne(i3,elem2.id,elem,false,prevEl);
                              }
                            }
                        }
                    }
                };
                }
              }
          });
          let tabTrLast;
          if (thisV.state.strgrouping.apply) {
            //необходимо обработать последние подытоги
            if (!!thisV.state.strgrouping.onSubItog) {
              tabTrLast=$(tabTr).last();
              if ($(tabTrLast).length>0) {
                const tabTrFirstTd=$(tabTr).first().prev().find('td.td_str_name');
                for (var i3 = (tabTrFirstTd.length-1); i3>=0 ; i3--) {
                  const idC=tabTrFirstTd[i3].id;
                  if (!!thisV.state.strgrouping.onSubItog[idC]) {
                      calcSubItogOne(i3,idC,tabTrLast[0],true,tabTrFirstTdMass[i3]);
                      tabTrLast=$(tabTrLast).next();
                  }
                }
              }
            }
          }
          if ((!!!thisV.state.strgrouping.onSubItog) || (!thisV.state.strgrouping.apply)) {
              tabTrLast=$(tabTr).last();
          }
          if (thisV.state.itogAll.apply) {
              //выводим общий итог
              //console.log('resItogAll',resItogAll);
              if (!!thisV.state.itogAll.onItogAll) {
                  thisV.state.itogAll.onItogAll(resItogAll,tabTrLast,thisV)
              }
              else {
                const thisItog=resItogAll,
                      itogBlank=thisItog.itogBlank,
                      tdStrVal=$(itogBlank).find('td.td_str_val'),
                      tekTdItog=$(tdStrVal).first();
                let styleC;
                if (typeof tekTdItog[0]!=='undefined') {
                  styleC=getComputedStyle(tekTdItog[0]);
                  $(tekTdItog).html(tx('olap.total'))
                              .css({'font-size':String(parseFloat(styleC.fontSize)+2)+'px','font-weight':800});
                }
                const tekTdValItog=$(itogBlank).find('td.td_val_val');
                if (typeof $(tekTdValItog).first()[0]!=='undefined') {
                  styleC=getComputedStyle($(tekTdValItog).first()[0]);
                  const styleTdValC={'font-size':String(parseFloat(styleC.fontSize)+2)+'px','font-weight':800};
                  if (!!thisV.state.itogAll.format) {
                    $(itogBlank).find('td.td_val_val').each(function(i,elem) {
                      $(elem).html(thisV.state.itogAll.format(thisItog.res[i].value));
                      $(elem).css(styleTdValC);
                    });
                  }
                  else {
                    $(itogBlank).find('td.td_val_val').each(function(i,elem) {
                      $(elem).html(thisItog.res[i].value);
                      $(elem).css(styleTdValC);
                    });
                  }
                }
                $(tabTrLast).after(itogBlank);
              }
              console.log('Всего строк ',resItogAll.count);
          }
          if (typeof tbodyL!=='undefined') {
            if (typeof tbodyL[0]!=='undefined') {
              thisV.setState({itemsStrgrouping:tbodyL[0].outerHTML,$itemsStrgrouping:tbodyL,$itemsStrgroupingBeg:$(tbodyL).clone()});
            }
          }
      }
    }

    dragStart(ev) {
       ev.originalEvent.dataTransfer.effectAllowed='move';
       if ($(ev.target).is('a.TabOLAPPol')) {
          ev.originalEvent.dataTransfer.setData("Text", 'nodrag');
          return false;
       }
       else if ($(ev.target).is('div.td_pok_name')) {
          ev.originalEvent.dataTransfer.setData("Text", 'nodrag');
          return false;
       }
       else if (($(ev.target).is('a.tab_sort_up')) || ($(ev.target).is('a.tab_sort_unup')) || ($(ev.target).is('img'))) {
          ev.originalEvent.dataTransfer.setData("Text", 'nodrag');
          return false;
       }
       else {
         ev.originalEvent.dataTransfer.setData("Text", ev.target.getAttribute('id'));
         return true;
       }
       ev.originalEvent.dataTransfer.setDragImage(ev.target,10,10);
       console.log('dragStart');
    }

    dragEnter(ev) {
      //console.log('dragEnter');
       ev.preventDefault();
       return true;
    }

    dragOver(ev) {
      //console.log('dragOver');
    	ev.preventDefault();
    }

    dragDrop(ev) {
      if (this.state.prRun) {
          //блокируем перетаскивание во время запроса данных
          return false;
      }
      const thisV=this;
      //пришедший ID
      const idIn=String(ev.originalEvent.dataTransfer.getData("Text"));
      if ((idIn==='nodrag') || (ev.originalEvent.dataTransfer.effectAllowed!=='move')) {
        return false;
      }
      //ячейки шапки таблицы
      const b_tab=$(".divForTableOLAP[id='"+thisV.props.obj.id+"']"),
            tabHeadTd=$(b_tab).find('td.td_pok_name,td.td_str_name,td.td_val_name');
      //определяем пришедший элемент (без подстановки idIn в строку CSS-селектора)
      let elIn=$(tabHeadTd).filter((_,el)=>(el.id===idIn)).first();
      if ($(elIn).length===0) {
        //значит это неиспользуемые поля
        elIn=$(b_tab).find('div.TabOLAPPol li.tab_pol').filter((_,el)=>(el.id===idIn));
      }
      //console.log(elIn);
      //текущий элемент
      let elOut=$(ev.target);
      if ((!$(elOut).is('a.TabOLAPPol')) & (!$(elOut).is('div.td_pok_name')) & ((!$(elOut).is('td')))) {
          elOut=$(elOut).closest('td');
      }
      const idOut=String($(elOut).attr('id'));
      //меняем OLAP-структуру в соответсвии с изменениями
      const dataNew={...this.state.data};

      //признак что можно делать переносы между категориями(осями:показатели/строки/значения показателей)
      let prOk=true;

      if (idIn===idOut) {
          return;
      }

      //переменная для запоминания положения в массиве(используется для корректного перемещения)
      let elInIndex,elInCat;
      function delIn(type) {
        elInCat=type;
        if ((dataNew[type].length>1) || (type==='tab_pol') || (type==='tab_pok')) {
          //удаляем из места объекта где находился, только если таких значений больше одного (чтобы строилось корректно и не делать доп.функционал+надежность)
          for (var i = 0; i < dataNew[type].length; i++) {
            if (dataNew[type][i].SYSNAME===idIn) {
              elInIndex=i;
              dataNew[type].splice(i,1)
              break;
            }
          }
        }
        else {
            thisV.refAlertPlus.current.setState({show:true,text:tx('olap.moveDenied')});
            prOk=false;
        }
      }
      if ($(elIn).hasClass('td_pok_name')) {
          delIn('tab_pok');
      }
      else if ($(elIn).hasClass('td_str_name')) {
          delIn('tab_str');
      }
      else if ($(elIn).hasClass('td_val_name')) {
          delIn('tab_val');
      }
      else if ($(elIn).hasClass('tab_pol')) {
          delIn('tab_pol');
      }

      function addOut(type) {
          //добавляем туда, куда отправили
          const newEl={"SYSNAME":idIn,"NAME":$(elIn).text().trim()}
          if ((type!=='tab_pol') & (type!=='tab_pok')) {
            for (var i = 0; i < dataNew[type].length; i++) {
              if (dataNew[type][i].SYSNAME===idOut) {
                if (type==='tab_val') {
                    newEl.AGGR="MAX";
                }
                if ((elInIndex<=i) & (type===elInCat)) {
                  dataNew[type].splice(i+1,0,newEl);
                }
                else {
                  dataNew[type].splice(i,0,newEl);
                }
                break;
              }
            }
          }
          else {
              if (!!!dataNew[type]) {
                  dataNew[type]=[];
              }
              dataNew[type].push(newEl);
          }
      }

      if (prOk) {
        if ($(elOut).hasClass('td_pok_name')) {
            addOut('tab_pok');
        }
        else if ($(elOut).hasClass('td_str_name')) {
            addOut('tab_str');
        }
        else if ($(elOut).hasClass('td_val_name')) {
            addOut('tab_val');
        }
        else if (($(elOut).is('a.TabOLAPPol')) || ($(elOut).find('a.TabOLAPPol').length>0)) {
            addOut('tab_pol');
        }

        //сохраняем без изменения состояния, производительность
        this.state.data=dataNew;
        this.getDataAPI();
      }
    }

    //объект индикатора загрузки (obj.stateLoadObj - ref)
    getLoadObj() {
      const ref=this.props.obj.stateLoadObj;
      return ((typeof ref==='object') && (ref!==null) && (ref.hasOwnProperty('current')) && (!!ref.current))?ref.current:null;
    }

    //есть панель действий таблицы
    isPanel() {
      return ((!!this.props.obj.addRow) || (!!this.props.obj.deleteRow) || (!!this.props.obj.dopAction) || (!!this.props.obj.editRow) || (this.graf));
    }

    //загрузка данных: dopActionIn - 'preDelete' (пересоздать временную таблицу на сервере) | 'onlyDelete' (только удалить её);
    //optsIn.append - подгрузить следующую страницу (obj.pageSize), optsIn.keepPos - при перезагрузке сохранить кол-во загруженных строк и прокрутку
    getDataAPI(dopActionIn,optsIn) {
      const thisV=this,
            opts=((typeof optsIn==='object') && (optsIn!==null))?optsIn:{},
            append=((opts.append===true) && (this.pageSize>0) && (!dopActionIn)),
            isDelete=(dopActionIn==='onlyDelete');
      if (this.state.prRun) {
        //не допускаем повторного запуска не дождавшись окончания предыдущего:
        //полную перезагрузку выполняем после него (preDelete не теряем), подгрузку страницы - нет (повторится при прокрутке)
        if ((!append) && (!isDelete) && (!this._unmounted)) {
          this.queuedLoad={
            dopAction:((this.queuedLoad?.dopAction==='preDelete') || (dopActionIn==='preDelete'))?'preDelete':dopActionIn,
            opts:{keepPos:(opts.keepPos===true)}
          };
        }
        return;
      }
      if ((isDelete) && (!this.state.tabname)) {
        //временной таблицы на сервере нет
        return;
      }
      const loadObj=this.getLoadObj(),
            showLoad=((!append) && (!isDelete) && (!!loadObj));
      if (showLoad) {
        loadObj.handleShow();
      }

      let dataIn,
          sizeReq=this.pageSize;
      if (!isDelete) {
        //копия: служебные поля запроса (dopAction, page...) не должны оставаться в state.data
        dataIn={...this.state.data};
        delete dataIn.dopAction;
        if (!!dopActionIn) {
          dataIn.dopAction=dopActionIn;
        }
        dataIn.tab_id=this.props.obj.id;
        //забираем параметры
        dataIn.params_val=getParamForAPI(this.props.obj);
        if (!!this.props.obj.params_val) {
          dataIn.params_val={...dataIn.params_val,...this.props.obj.params_val};
        }
        if (this.pageSize>0) {
          let pageReq=1;
          if (append) {
            pageReq=this.state.page+1;
          }
          else if ((opts.keepPos===true) && (this.state.page>1)) {
            //одним запросом столько строк, сколько было загружено (кратно pageSize)
            sizeReq=Math.min(this.pageSize*this.state.page,Math.floor(olapPageSizeMax/this.pageSize)*this.pageSize);
          }
          dataIn.page=pageReq;
          dataIn.page_size=sizeReq;
          if (!!this.state.sortStr) {
            dataIn.sort_str=this.state.sortStr;
          }
        }
      }
      else {
        dataIn={dopAction:dopActionIn};
      }

      dataIn.error=false;
      if (!!this.props.obj.beforeLoadData) {
          this.props.obj.beforeLoadData(this,dataIn);
      }
      if (dataIn.error) {
        if (showLoad) {
          loadObj.handleHide();
        }
        return;
      }
      if (!!this.state.tabname) {
        dataIn.tabname=this.state.tabname;
        dataIn.countall=this.state.countall;
      }
      const time00=performance.now(),
            keepPos=((!append) && (!isDelete) && (opts.keepPos===true)),
            scrollTopSaved=(!!this.refScroll.current)?this.refScroll.current.scrollTop:0;
      if (!this._unmounted) {
        thisV.setState({prRun:true,loadingMore:append});
      }
      //окончание запроса (в т.ч. с ошибкой): снимаем блокировку, затем отложенная перезагрузка
      //или подгрузка следующей страницы, если область прокрутки не заполнена
      const finish=()=>{
        thisV.setState({prRun:false,loadingMore:false},()=>{
          const queued=thisV.queuedLoad;
          thisV.queuedLoad=undefined;
          if (!!queued) {
            thisV.getDataAPI(queued.dopAction,queued.opts);
          }
          else {
            thisV.checkLoadMore();
          }
        });
      };
      const setRes=(data)=>{
        if (this._unmounted) {
          //ответ пришёл после размонтирования
          return false;
        }
        if (isDelete) {
          return true;
        }
        const time01=performance.now();
        console.log('Время получения данных '+secondstotime(time01,time00));
        if (showLoad) {
          const loadObjEnd=thisV.getLoadObj();
          if (!!loadObjEnd) {
            loadObjEnd.handleHide();
          }
        }
        if ((typeof data!=='object') || (data===null) || (typeof data.tab_html!=='string') || (data.tab_html.trim()==='')) {
          console.log('err TableOLAP getDataAPI',data);
          thisV.refAlertPlus.current?.handleShow(((typeof data?.err==='string') && (data.err!==''))?data.err:tx('olap.loadError'));
          finish();
          return false;
        }
        if (append) {
          thisV.appendPage(data);
          finish();
          return true;
        }

        data.tab_html=$(data.tab_html);
        translateOlapHtml(data.tab_html);
        const b_tab_null=$(data.tab_html).find("tr.tr_pok.null td.null");
        //прежнюю панель (отрисованную React) не трогаем: при prPanelMove React уберёт её сам
        thisV.prPanelMove=false;
        if (thisV.isPanel()) {
          //перемещаем панель действий в пустую ячейку шапки, если она есть
          if ($(b_tab_null).length>0) {
            thisV.prPanelMove=true;
            $(b_tab_null).append('<div class="TabOLAPPanelAction">'+thisV.panel[0].childNodes[0].innerHTML+'</div>')
                          .append('<div class="TabOLAPPol">'+thisV.getUlTabPol()+'</div>');
          }
        }
        else if ((+data.countall>0) && ($(b_tab_null).length>0)) {
          thisV.prPanelMove=true;
          $(b_tab_null).append('<div class="TabOLAPPol">'+thisV.getUlTabPol()+'</div>');
        }
        if (data.tab_html.length===0) {
          thisV.refAlertPlus.current?.handleShow(tx('olap.loadError'));
          finish();
          return false;
        }
        if ((thisV.pageSize>0) && (!!thisV.state.sortStr)) {
          //текущая серверная сортировка - подсвечиваем стрелку
          $(data.tab_html).find('td.td_str_name[id="'+thisV.state.sortStr.SYSNAME+'"] a.'+((thisV.state.sortStr.DESC)?'tab_sort_unup':'tab_sort_up'))
                          .addClass('olapSortActive');
        }
        const html=data.tab_html[0].outerHTML;
        //новый DOM таблицы, даже если html совпал (дописанные страницы и изменения через jQuery сбрасываются)
        ++thisV.tableKey;
        const newObj={
          items:html,
          itemsBase:html,
          itemsStrgrouping:undefined,
          $itemsStrgrouping:undefined,
          $itemsStrgroupingBeg:undefined,
          //выбранные строки/ячейки указывали на старый DOM
          selectRow:[],
          selectTd:[],
          tabname:data.tabname,
          countall:data.countall
        };
        if (thisV.pageSize>0) {
          newObj.page=Math.max(1,Math.floor(sizeReq/thisV.pageSize));
          newObj.rowsTotal=(+data.rows_total) || 0;
          newObj.rowsLoaded=(+data.rows_page) || 0;
        }
        if (!thisV.state.data.hasOwnProperty('tab_val')) {
          const newObjData={...thisV.state.data};
          newObjData.tab_pok=data.tab_pok;
          newObjData.tab_pol=data.tab_pol;
          newObjData.tab_str=data.tab_str;
          newObjData.tab_val=data.tab_val;
          newObj.data=newObjData;
        }
        if ((data.dbtype==='mssql') && (+data.countall===0)) {
            //для MSSQL не создается таблица если нет строк
            newObj.tabname=undefined;
        }
        thisV.setState(newObj);
        if (!!thisV.refScroll.current) {
          thisV.refScroll.current.scrollTop=(keepPos)?scrollTopSaved:0;
        }
        if (thisV.pageSize===0) {
          if (thisV.voidDel) {
            thisV.getVoidDel();
          }
          if (!!thisV.props.obj.beforeGrouping) {
              thisV.props.obj.beforeGrouping(thisV);
          }
          thisV.getStrgrouping();
          if (!!thisV.props.obj.afterGrouping) {
              thisV.props.obj.afterGrouping(thisV);
          }
        }
        const time02=performance.now();
        console.log('Время обработки данных '+secondstotime(time02,time01));
        console.log('Общее время '+secondstotime(time02,time00));

        if (!!thisV.props.obj.afterLoadData) {
            thisV.props.obj.afterLoadData(thisV,data);
        }
        finish();
        return true;
      }
      const getApi=async ()=>{
        let res;
        try {
          if (!!thisV.props.obj.apiMethod) {
            res=await apiStr[thisV.props.obj.apiMethod](dataIn);
          }
          else if (!!thisV.props.obj.apiDataFunc) {
            res=await thisV.props.obj.apiDataFunc(thisV.props.obj.apiData,dataIn,thisV);
          }
        } catch (err) {
          console.log('err TableOLAP getApi',err);
          res=undefined;
        }
        setRes(res);
      }
      if ((typeof apiStr[thisV.props.obj.apiMethod]==='function') || (!!thisV.props.obj.apiDataFunc)) {
          getApi();
      }
      else if (typeof thisV.props.obj.apiMethod==='string') {
        //метода ещё нет (ждём авторизации) - ожидание прекращается при размонтировании
        waitApiMethod(thisV.props.obj.apiMethod,this).then((isOk)=>{
          if (isOk) {
            getApi();
          }
        });
      }
    }

    //следующая страница: строки дописываются в DOM напрямую и в items (itemsBase и отрисовка React не меняются)
    appendPage(data) {
      const $rows=$(data.tab_html).children('tr'),
            table=this.refTable.current,
            rowsPage=(+data.rows_page) || 0,
            endTag='</tbody>',
            items=this.state.items;
      let rowsHtml='';
      $rows.each(function(i,el) {
        rowsHtml+=el.outerHTML;
      });
      if ((!!table) && (!!table.tBodies[0]) && ($rows.length>0)) {
        $(table.tBodies[0]).append($rows);
      }
      this.setState({
        items:((typeof items==='string') && (items.endsWith(endTag)))?items.slice(0,-endTag.length)+rowsHtml+endTag:items,
        page:this.state.page+1,
        rowsLoaded:this.state.rowsLoaded+rowsPage,
        //пустая страница (данные изменились) - дальше не подгружаем
        rowsTotal:(rowsPage>0)?((+data.rows_total) || 0):this.state.rowsLoaded
      });
    }

    hasMorePages() {
      return ((this.pageSize>0) && (typeof this.state.rowsTotal==='number') && (this.state.rowsLoaded<this.state.rowsTotal));
    }

    //подгрузка следующей страницы, когда прокрутка дошла почти до низа (или область прокрутки не заполнена)
    checkLoadMore() {
      const el=this.refScroll.current;
      //clientHeight 0 - таблица скрыта (иначе подгрузились бы все страницы подряд)
      if ((this._unmounted) || (this.state.prRun) || (!this.hasMorePages()) || (!el) || (el.clientHeight===0)) {
        return;
      }
      if ((el.scrollTop+el.clientHeight)>=(el.scrollHeight-olapLoadMoreGapPx)) {
        this.getDataAPI(undefined,{append:true});
      }
    }

    onScrollTable() {
      this.checkLoadMore();
    }

    onResize() {
      if (!this.resizeRaf) {
        this.resizeRaf=requestAnimationFrame(()=>{
          this.resizeRaf=0;
          this.applyStickyHead(true);
        });
      }
    }

    //закреплённая шапка: шапка - строки tr.tr_pok/tr.tr_name_col в начале tbody (не thead), поэтому sticky ставится их ячейкам
    //с top = смещение строки. Рамки (border-collapse:separate - иначе не двигаются с ячейкой): у всех справа/снизу,
    //сверху - у первой строки шапки (olapEdgeT), слева - у ячеек первого столбца (olapEdgeL)
    applyStickyHead(force) {
      const table=this.refTable.current;
      if ((!this.stickyHead) || (!table) || (table.rows.length===0)) {
        return;
      }
      //пересчёт только при смене строк (новый DOM, подгрузка страницы) или изменении размеров окна
      if ((force!==true) && (table._olapStickyFirst===table.rows[0]) && (table._olapStickyCount===table.rows.length)) {
        return;
      }
      table._olapStickyFirst=table.rows[0];
      table._olapStickyCount=table.rows.length;
      //сначала все замеры, потом изменения (иначе пересчёт раскладки на каждой строке)
      const tableRect=table.getBoundingClientRect(),
            heads=[],
            edgeL=[];
      for (const tr of table.rows) {
        if ((tr.classList.contains('tr_pok')) || (tr.classList.contains('tr_name_col'))) {
          heads.push({tr,top:Math.round(tr.getBoundingClientRect().top-tableRect.top)});
        }
        const td0=tr.cells[0];
        if ((!!td0) && (!td0.classList.contains('null')) && ((td0.getBoundingClientRect().left-tableRect.left)<1)) {
          edgeL.push(td0);
        }
      }
      let isTopDone=false;
      for (const el of heads) {
        const cells=Array.from(el.tr.cells),
              isTop=((!isTopDone) && (cells.some(td=>!td.classList.contains('null'))));
        for (const td of cells) {
          td.classList.add('olapStickyCell');
          td.style.top=el.top+'px';
          if ((isTop) && (!td.classList.contains('null'))) {
            td.classList.add('olapEdgeT');
          }
        }
        if (isTop) {
          isTopDone=true;
        }
      }
      if (heads.length===0) {
        //без шапки (например "Набор данных пуст") - верхняя рамка у первой строки
        for (const td of table.rows[0].cells) {
          td.classList.add('olapEdgeT');
        }
      }
      for (const td of edgeL) {
        td.classList.add('olapEdgeL');
      }
    }

    //обработчики строк (obj.rowEvents) висят на самих tr - перевешиваем при смене строк
    bindRowEvents() {
      const thisV=this,
            table=this.refTable.current;
      if ((!this.props.obj.rowEvents) || (!table)) {
        return;
      }
      if ((table._olapRowEvFirst===table.rows[0]) && (table._olapRowEvCount===table.rows.length)) {
        return;
      }
      table._olapRowEvFirst=table.rows[0];
      table._olapRowEvCount=table.rows.length;
      const trC=$(table).find('tr'),
            evMap={onClick:'click',onDoubleClick:'dblclick',onMouseout:'mouseout',onMouseover:'mouseover',onHover:'mouseenter mouseleave'};
      $(trC).off('.olapRowEv');
      for (const key in evMap) {
        if (!!this.props.obj.rowEvents[key]) {
          $(trC).on(evMap[key].split(' ').map(el=>el+'.olapRowEv').join(' '),function(event) {
            //актуальный obj (пересоздаётся при рендере родителя)
            const fn=thisV.props.obj.rowEvents?.[key];
            if (!!fn) {
              fn(event,this,thisV);
            }
          });
        }
      }
    }

    getDataByVal(event,tr,arrStr,arrPol) {
      console.log(event,tr);
      const tbody=$(tr).closest('tbody'),
            thisTd=$(event.target).closest('td'),
            thisIndex=$(thisTd).index(),
            tdStrAll=$(tr).find('td.td_str_val');
      const res={
        str:{},
        pol:{},
        val:{}
      };
      const valDivVis=$(thisTd).find('div.visible'),
            valDivUnvis=$(thisTd).find('div.unvisible');
      if ($(valDivVis).length>0) {
        res.val={
          vis:$(valDivVis).text(),
          unvis:$(valDivUnvis).text(),
        }  
      }
      else {
        res.val.vis=$(thisTd).text();
      }
      for (const oneStr of arrStr) {
        const smTd=$(tdStrAll).filter(`[id="${oneStr}"]`),
              divVis=$(smTd).find('div.visible'),
              divUnvis=$(smTd).find('div.unvisible');
        if ($(divVis).length>0) {           
          res.str[oneStr]={
            vis:$(divVis).text(),
            unvis:$(divUnvis).text()
          }
        }
        else {
          res.str[oneStr]={
            vis:$(smTd).text()
          }  
        }
      }
      const trPolAll=$(tbody).find('tr.tr_pok');
      for (const onePol of arrPol) {
        const tdPokSN=$(trPolAll).filter(`[id="${onePol}"]`).find('td.td_pok');     
        let colspanAdd=0;
        for (const indexStr in tdPokSN) {
          const index=+indexStr;
          const el=tdPokSN[index];
          colspanAdd+=(($(el).is("[colspan]") && (+$(el).attr('colspan')>1))?+$(el).attr('colspan')-1:0);                
          const indexBeg=index+$(tdStrAll).length,
                indexEnd=indexBeg+colspanAdd;
          if ((thisIndex>=indexBeg) && (thisIndex<=indexEnd)) {
            const divVis=$(el).find('div.visible'),
                  divUnvis=$(el).find('div.unvisible');
            if ($(divVis).length>0) {      
              res.pol[onePol]={
                vis:$(divVis).text(),
                unvis:$(divUnvis).text()
              }
            }
            else {
              res.pol[onePol]={
                vis:$(el).text()
              }
            }
            break;
          }
        }
      }
      return res;
    }


    componentDidMount() {
        if (!!!this.props.obj.parParentID) {
            this.getDataAPI();
        }

        //любые действия внутри таблицы
        let thisV=this;
        if (!!this.props.obj.freeAction) {
          this.props.obj.freeAction.forEach((item) => {
            $("div#root").on(item.event, "table.tableOLAP[id='"+this.props.obj.id+"'] "+item.element, function(event) {
                  item.function(event,this,thisV);
            });
          });
        }

        //события Drug and Drop
        $("div#root").on('dragstart', "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_pok_name,"+
                                      "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_str_name,"+
                                      "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_val_name,"+
                                      "a.TabOLAPPol[id='"+this.props.obj.id+"'],"+
                                      "ul.tableOLAP[id='"+this.props.obj.id+"'] li.liTableOLAP", this.dragStart);
        $("div#root").on('dragenter', "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_pok_name,"+
                                      "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_str_name,"+
                                      "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_val_name,"+
                                      "a.TabOLAPPol[id='"+this.props.obj.id+"'],"+
                                      "ul.tableOLAP[id='"+this.props.obj.id+"'] li.liTableOLAP,"+
                                      "div.divTableOLAP.td_pok_name[id='"+this.props.obj.id+"']", this.dragEnter);
        $("div#root").on('dragover', "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_pok_name,"+
                                      "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_str_name,"+
                                      "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_val_name,"+
                                      "a.TabOLAPPol[id='"+this.props.obj.id+"'],"+
                                      "ul.tableOLAP[id='"+this.props.obj.id+"'] li.liTableOLAP,"+
                                      "div.divTableOLAP.td_pok_name[id='"+this.props.obj.id+"']", this.dragOver);
        $("div#root").on('drop', "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_pok_name,"+
                                      "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_str_name,"+
                                      "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_val_name,"+
                                      "a.TabOLAPPol[id='"+this.props.obj.id+"'],"+
                                      "div.divTableOLAP.td_pok_name[id='"+this.props.obj.id+"']", this.dragDrop);
        $("div#root").on('click', "a.TabOLAPPol[id='"+this.props.obj.id+"']",function() {
            const elNext=$(this).next();
            if ($(elNext).is(':visible')) {
                $(elNext).hide();
            }
            else {
                $(elNext).show();
            }
        });

        //события контекстного меню
        $("div#root").on('contextmenu', "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_val_name",function(e) {
          if (thisV.state.prRun) {
              //блокируем во время запроса данных
              return false;
          }
          e.preventDefault();
          //определяем текущее значение
          const idC=$(this).attr('id');
          let tekAggr;
          for (var i = 0; i < thisV.state.data.tab_val.length; i++) {
            if (thisV.state.data.tab_val[i].SYSNAME===idC) {
              tekAggr=thisV.state.data.tab_val[i].AGGR;
              break;
            }
          }
          const posCursor=getCursorPosition(e);
          const b_tab=$(".divForTableOLAP[id='"+thisV.props.obj.id+"']");
          $(b_tab).find('div.divContextMenu')
                  .css({left:posCursor.x,top:posCursor.y})
                  .attr('idTabVal',idC)
                    .html('<p class="label">'+tx('olap.aggr')+'</p>'+
                           '<p><input name="aggr" type="radio" id="MAX" value="MAX" '+((tekAggr==="MAX")?"checked":"")+' style="margin-right:1rem;"><label for="MAX">'+tx('olap.max')+'</label></p>'+
                            '<p><input name="aggr" type="radio" id="MIN" value="MIN" '+((tekAggr==="MIN")?"checked":"")+' style="margin-right:1rem;"><label for="MIN">'+tx('olap.min')+'</label></p>'+
                            '<p><input name="aggr" type="radio" id="SUM" value="SUM" '+((tekAggr==="SUM")?"checked":"")+' style="margin-right:1rem;"><label for="SUM">'+tx('olap.sum')+'</label></p>'+
                            '<p><input name="aggr" type="radio" id="AVG" value="AVG" '+((tekAggr==="AVG")?"checked":"")+' style="margin-right:1rem;"><label for="AVG">'+tx('olap.avg')+'</label></p>'+
                            '<p><input name="aggr" type="radio" id="COUNT" value="COUNT" '+((tekAggr==="COUNT")?"checked":"")+' style="margin-right:1rem;"><label for="COUNT">'+tx('olap.count')+'</label></p>')
                  .show();
        });
        $("div#root").on('change', ".divForTableOLAP[id='"+thisV.props.obj.id+"'] div.divContextMenu input[name='aggr']",function(e) {
          const contextMenu=$(this).closest('div.divContextMenu'),
                idC=$(contextMenu).attr('idTabVal');
          for (var i = 0; i < thisV.state.data.tab_val.length; i++) {
            if (thisV.state.data.tab_val[i].SYSNAME===idC) {
              thisV.state.data.tab_val[i].AGGR=$(this).val();
              $(contextMenu).hide();
              thisV.getDataAPI();
              break;
            }
          }
        })

        //сортировка строк по клику
        const sortRows=(aEl,desc)=>{
          const tdHead=$(aEl).closest('td'),
                indexCol=$(tdHead).index(),
                tableTag=$(aEl).closest("table.tableOLAP[id='"+thisV.props.obj.id+"']");
          if ((thisV.pageSize>0) && ($(tdHead).hasClass('td_str_name'))) {
            //постраничная подгрузка: по полю строк сортирует сервер (загружены не все строки), заново с первой страницы
            thisV.setState({sortStr:{SYSNAME:String($(tdHead).attr('id')),DESC:desc}},()=>{
              thisV.getDataAPI();
            });
            return;
          }
          if (!!thisV.state.itemsStrgrouping) {
            //действия проводим над таблицей из состояния после загрузки, т.к. могла измениться за счёт схлопывания строк
            $(tableTag).html(thisV.state.items);
            thisV.applyStickyHead(true);
            thisV.bindRowEvents();
          }
          //иначе сортируем текущие строки: изменения в них (чекбоксы, выбор строки) сохраняются
          const tbody=$(tableTag).children('tbody').first(),
                trTab=$(tbody).children('tr.tr_tab');
          const sortTab=$(trTab).sort(function(a, b) { // сортируем
              const tek_str_a=$(a).find('td:eq('+indexCol+')').text().replace(',',"."),
                    tek_str_b=$(b).find('td:eq('+indexCol+')').text().replace(',',"."),
                    tek_num_a=parseFloat(tek_str_a),
                    tek_num_b=parseFloat(tek_str_b),
                    res=((isNaN(tek_num_a)) || (isNaN(tek_num_b)))?tek_str_a.localeCompare(tek_str_b):(tek_num_a-tek_num_b);
              return (desc)?-res:res;
          });
          //append переносит строки в конец в новом порядке (обработчики строк сохраняются)
          $(tbody).append(sortTab);
        };
        $("div#root").on('click', "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td a.tab_sort_up",function() {
          sortRows(this,false);
        });
        $("div#root").on('click', "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td a.tab_sort_unup",function() {
          sortRows(this,true);
        });

        window.addEventListener('resize',this.onResize);

        if ((!!thisV.props.obj.addRow) || (!!thisV.props.obj.deleteRow) || (!!thisV.props.obj.dopAction) || (!!thisV.props.obj.editRow) || (this.graf)) {
            //события панели
            if (!!thisV.props.obj.addRow) {
              $("div#root").on('click', ".divForTableOLAP[id='"+thisV.props.obj.id+"'] li.tableDBaddRow",function() {
                  thisV.props.obj.addRow(thisV)
              })
            }
            if (!!thisV.props.obj.editRow) {
                $("div#root").on('click', ".divForTableOLAP[id='"+thisV.props.obj.id+"'] li.tableDBeditRow",function() {
                    thisV.props.obj.editRow(thisV);
                });
            }
            if (!!thisV.props.obj.deleteRow) {
                $("div#root").on('click', ".divForTableOLAP[id='"+thisV.props.obj.id+"'] li.tableDBdeleteRow",function() {
                  thisV.props.obj.deleteRow(thisV);
                });
            }
            if (!!thisV.props.obj.dopAction) {
                $("div#root").on('click', ".divForTableOLAP[id='"+thisV.props.obj.id+"'] li.tableDBdopActionBlok",function() {
                    thisV.ul_oda=$(this).find('ul.tableDBdopAction');
                    if (!$(thisV.ul_oda).is(':visible')) {
                        $(thisV.ul_oda).show();
                        /*var this_top=$(this).offset().top+30,
                            this_left=$(this).offset().left+3;
                        $(thisV.ul_oda).css({'left':this_left+'px','top':this_top+'px'});*/
                        thisV.pr_tableDBdopAction_vis=true;
                    }
                    else {
                        $(thisV.ul_oda).hide();
                        thisV.pr_tableDBdopAction_vis=false;
                    }
                });

                //$('main').bind('scroll', thisV.panelScroll);

                thisV.props.obj.dopAction.forEach((item) => {
                  $("div#root").on('click', ".divForTableOLAP[id='"+thisV.props.obj.id+"'] ul.tableDBdopAction.ul_cons.second-level li.tableDBdopAction[id='"+item.id+"']",function() {
                      item.callback(thisV);
                  });
                })
            }

            //кнопка графика
            if (this.graf) {
              $("div#root").on('click', ".divForTableOLAP[id='"+thisV.props.obj.id+"'] li.table_graf",this.getGraf);
            }
        }

        //событие разворачивания свернутых/сгруппированых строк
        $("div#root").on('click', "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td a.unwrapTrOLAP",function() {
          const time00 = performance.now();
          const tabTr=thisV.state.$itemsStrgrouping,
                //tabTr=$("table.tableOLAP[id='"+thisV.props.obj.id+"'] tbody"),
                thisID=this.id,
                tdStrName=$(tabTr).find('tr.tr_name_col td.td_str_name');
          //номер текущей группировки
          let i0;
          for (i0 = 0; i0 < tdStrName.length; i0++) {
            let tekID=tdStrName[i0].id;
            if ((!!thisV.state.strgrouping.onSubItog[tekID]) & (tekID===thisID)) {
                break;
            }
          }
          //ищем ближайшую группировку
          let idNext;
          let i;
          for (i = (i0+1); i < tdStrName.length; i++) {
            let tekID=tdStrName[i].id;
            if ((!!thisV.state.strgrouping.onSubItog[tekID]) & (tekID!==thisID)) {
                idNext=tekID;
                break;
            }
          }

          /*let tekTd=$(this).closest('td');
          const tekTrOld=$(tekTd).closest('tr');*/
          const tekTdTrue=$(this).closest('td'),
                tekTrOldTrue=$(tekTdTrue).closest('tr');
          //необходимо найти ячейку и строку в виртуальном DOM
          const tekTrOld=$(tabTr).find('tr:eq('+$(tekTrOldTrue).index()+')');
          let tekTd=$(tekTrOld).find('td:eq('+$(tekTdTrue).index()+')');
          let tekTr=tekTrOld;

          //считаем кол-во развернутых строк
          let countUnwrap=0;

          const tekTrNewIndex=$(tekTrOld).index();
          let maxRight;
          if (!!idNext) {
              maxRight=-1;
          }
          else {
              maxRight=tdStrName.length-1;
          }

          function incRowspanAbove(iFunc,tekTrNew) {
            //необходимо всем идущим до этого объединениям увеличить rowspan на единицу
            for (var i4 = (iFunc-1); i4>=0; i4--) {
              let prevTrTd;
              if (!!!tdRowspanAbove[tdStrName[i4].id]) {
                  let prevTr,
                      maxIndex=0;
                  if (i4>i0)  {
                      maxIndex=tekTrNewIndex;
                  }
                  //в случае наличия следующей группировки может передаваться строка с этой группировкой, поэтому запоминаем индекс на основе пришедшей строки
                  const  tekTrNewNextIndex=$(tekTrNew).index();
                  prevTr=$(tekTr);
                  prevTrTd=$(prevTr).find('td.td_str_val[id="'+tdStrName[i4].id+'"]');
                  //ищем ближайшую подходящую строку
                  while (($(prevTrTd).length===0) || ($(prevTr).is('[pritog]'))) {
                    prevTr=$(prevTr).prev();
                    const prevTrIndex=$(prevTr).index();
                    if (($(prevTr).length===0) || (maxIndex>prevTrIndex)) {
                      break;
                    }
                    else {
                      prevTrTd=$(prevTr).find('td.td_str_val[id="'+tdStrName[i4].id+'"]');
                    }
                  }
                  if ($(prevTrTd).length>0) {
                    const prevTrTdIndex=$(prevTr).index();
                    if (prevTrTdIndex!==tekTrNewNextIndex) {
                      if ((i4>i0) & (i4<maxRight)) {
                        let dopRowspan=+$(prevTrTd).attr('rowspancalc');
                        if (isNaN(dopRowspan)) {
                            dopRowspan=+$(prevTrTd).attr('rowspan');
                            if (isNaN(dopRowspan)) {
                              dopRowspan=1;
                            }
                            $(prevTrTd).attr('rowspan',++dopRowspan);
                        }
                        else {
                            $(prevTrTd).attr('rowspan',dopRowspan);
                        }

                      }
                      else {
                        let dopRowspan=+$(prevTrTd).attr('rowspan');
                        if (isNaN(dopRowspan)) {
                            dopRowspan=1;
                        }
                        $(prevTrTd).attr('rowspan',++dopRowspan);
                      }
                    }
                  }
              }
              else {
                prevTrTd=$(tdRowspanAbove[tdStrName[i4].id]);
                let dopRowspan=+$(prevTrTd).attr('rowspan');
                if (isNaN(dopRowspan)) {
                    dopRowspan=1;
                }
                $(prevTrTd).attr('rowspan',++dopRowspan);
              }
            }
          }

          //функция создания одной группировки
          function setOneGroupe(thisID,tekTrNew,begI2,idNext,prDopInc) {
            if (!!idNext) {
              if (typeof prDopInc!=='boolean') {
                  prDopInc=false;
              }
              const tdStrValTrue=$(tekTrNew).find('td.td_str_val'),
                    tdStrValNextIndex=$(tdStrValTrue).filter('#'+idNext).index(),
                    tdStrValTrueLength=$(tdStrValTrue).length;
              let tdStrVal=$(tdStrValTrue).clone();
              let firstTd;
              //ищем id первого подытога, чтобы понять что делать со строкой
              for (var i2 = begI2; i2 < tdStrName.length; i2++) {
                if (!!thisV.state.strgrouping.onSubItog[tdStrName[i2].id]) {
                  firstTd=$(tdStrVal).filter('#'+tdStrName[i2].id).clone()[0];
                  break;
                }
              }
              if (!!firstTd) {
                if (firstTd.id===idNext) {
                  //ищем ближайший подытог для найденного ID подытога, чтобы корректно отобразить группировку
                  let tekTrNext=$(tekTrNew).next();
                  while (!$(tekTrNext).is('[pritog][itogid="'+idNext+'"]')) {
                      tekTrNext=$(tekTrNext).next();
                  }
                  if ($(tekTrNext).length>0) {
                    const trPrevClone=$(tekTrNew).clone();
                    $(tekTrNew).html(tekTrNext[0].innerHTML);
                    const firstTdNew=$(tekTrNew).find('td.td_str_val[id="'+idNext+'"]:first'),
                          endPrepend=tdStrValTrueLength-tdStrValNextIndex;
                    $(firstTdNew).html('<a class="unwrapTrOLAP" id="'+idNext+'" title="'+tx('olap.expand')+'">&#9658;</a>'+firstTd.innerHTML)
                                 .attr('colspan',endPrepend);
                    for (var j = 0; j < (tdStrValTrueLength-endPrepend); j++) {
                      $(firstTdNew).before($(tdStrVal[j]).clone());
                    }
                    if (prDopInc) {
                      $(tekTrNew).show();
                      ++countUnwrap;

                      //
                      incRowspanAbove(i,tekTrNew);

                    }
                    $(tekTrNext).html(trPrevClone[0].innerHTML);
                  }
                }
              }
            }
          }

          //находим строку подытогов и или воостанавливаем ячейки на этой строке либо формируем следующий подытог
          //иначе не сможем корректно обработать строку следующую за первой строкой
          while ($(tekTr).length>0) {
              tekTr=$(tekTr).next();
              if ($(tekTr).is('[pritog][itogid="'+thisID+'"]')) {
                break;
              }
          }
          if ($(tekTr).length>0) {
            const tekTrClone=$(tekTrOld).clone(),
                  tekTrCloneTdStrVal=$(tekTrClone).find('td.td_str_val');
            $(tekTrOld).html(tekTr[0].innerHTML);
            //восстанавливаем rowspan
            const tekTrOldTd=$(tekTrOld).find('td.td_str_val');
            $(tekTrOldTd).each(function(i5,elem5) {
                //необходимо в строке группировки всем ячейкам между текущим подытогом и максимальной ячейкой (в случае отсутствия следующего подытога: в этом случае maxRight равно -1) взять вычисленный
                //rowspan, т.к. в момент пересчета rowspan эти ячейки были недоступны и в принципе не нуждались в пересчете
                //смотрим принадлежность к таким ячейкам
                let prI6=false;
                for (var i6 = (i0+1); i6 < maxRight; i6++) {
                  if (tdStrName[i6].id===elem5.id) {
                    prI6=true;
                    break;
                  }
                }
                if (!prI6) {
                  let dopRowspan=+$(tekTrCloneTdStrVal).filter('#'+elem5.id).attr('rowspan');
                  if (!isNaN(dopRowspan)) {
                    $(elem5).attr('rowspan',dopRowspan);
                  }
                }
                else {
                  let dopRowspan=+$(elem5).attr('rowspancalc');
                  if (!isNaN(dopRowspan)) {
                      $(elem5).attr('rowspan',dopRowspan);
                  }
                  else {
                      const tekTrCloneTdStrValOne=$(tekTrCloneTdStrVal).filter('#'+elem5.id);
                      dopRowspan=$(tekTrCloneTdStrValOne).attr('rowspan');
                      if (!isNaN(dopRowspan)) {
                          $(elem5).attr('rowspan',dopRowspan);
                      }
                  }
                }
              });

            const tekTrOldTdThisID=$(tekTrOldTd).filter('#'+thisID);
            if ($(tekTrOldTdThisID).find('a.wrapTrOLAP').length===0) {
              $(tekTrOldTdThisID).prepend('<a class="wrapTrOLAP" id="'+thisID+'" title="'+tx('olap.collapse')+'">&#9660;</a>');
            }

            $(tekTr).html(tekTrClone[0].innerHTML)
                    .find('td.td_str_val[id="'+thisID+'"]').first()
                    .html((!!thisV.state.strgrouping.onSubItog[thisID].label)?thisV.state.strgrouping.onSubItog[thisID].label:tx('olap.subtotal'))
                    .attr('rowspan',1);
            $(tekTr).show();
            ++countUnwrap;
            //необходимо всем идущим до этого объединениям увеличить rowspan на единицу и удалить лишние ячейки в подытогах
            for (var i4 = (i0-1); i4>=0; i4--) {
              $(tekTr).find('td.td_str_val[id="'+tdStrName[i4].id+'"]').remove();
              let prevTr=$(tekTr).prev(),
                  prevTrTd=$(prevTr).find('td.td_str_val[id="'+tdStrName[i4].id+'"]');
              //ищем ближашую подходящую строку
              while (($(prevTrTd).length===0) || ($(prevTr).is('[pritog]'))) {
                prevTr=$(prevTr).prev();
                if ($(prevTr).length>0) {
                  prevTrTd=$(prevTr).find('td.td_str_val[id="'+tdStrName[i4].id+'"]');
                }
                else {
                  break;
                }
              }
              if ($(prevTrTd).length>0) {
                //if ($(prevTr).index()!==$(tekTrOld).index()) {
                  let dopRowspan=+$(prevTrTd).attr('rowspan');
                  if (isNaN(dopRowspan)) {
                      dopRowspan=1;
                  }
                  $(prevTrTd).attr('rowspan',++dopRowspan);
                //}

              }
            }

            //находим ближайшую группировку, если есть и обрабатываем
            setOneGroupe(thisID,tekTrOld,(i0+1),idNext);
          }

          //используется для повышения производительности засчет запоминания
          //ячеек для которых необходимо увеличивать rowspan, но которые находятся выше или на одном уровне с текущей выбранной строкой
          tekTd=$(tekTrOld).find('#'+thisID+'.td_str_val');
          const tdRowspanAbove={};
          tdRowspanAbove[tekTd[0].id]=tekTd[0];
          for (let i4 = (i0-1); i4>=0; i4--) {
            let prevTr=$(tekTrOld),
                prevTrTd=$(prevTr).find('td.td_str_val[id="'+tdStrName[i4].id+'"]');
            //ищем ближайшую подходящую строку
            while (($(prevTrTd).length===0) || ($(prevTr).is('[pritog]'))) {
              prevTr=$(prevTr).prev();
              prevTrTd=$(prevTr).find('td.td_str_val[id="'+tdStrName[i4].id+'"]');
            }
            if ($(prevTrTd).length>0) {
              tdRowspanAbove[prevTrTd[0].id]=prevTrTd[0];
            }
          }

          //обрабатываем остальные строки
          tekTr=tekTrOld;
          while ($(tekTr).length>0) {
              tekTr=$(tekTr).next();
              if ($(tekTr).is('[pritog][itogid="'+thisID+'"]')) {
                break;
              }
              else {
                  if (!!!idNext) {
                    //ищем номер этой ячейки, она точно нулевая, т.к. произведена подготовка после подгрузки данных
                    const tekTd=$(tekTr).find('td.td_str_val').first();
                    let i3;
                    for (i3 = 0; i3 < tdStrName.length; i3++) {
                      if (tdStrName[i3].id===tekTd[0].id) {
                          break;
                      }
                    }
                    $(tekTr).show();
                    ++countUnwrap;
                    //необходимо всем идущим до этого объединениям увеличить rowspan на единицу и удалить лишние ячейки в подытогах
                    incRowspanAbove(i3,tekTrOld);
                  }
                  else if (!$(tekTr).is('[pritog]')) {
                      //находим ближайшую группировку, если есть и обрабатываем
                      setOneGroupe(thisID,tekTr,(i0+1),idNext,true);
                  }
              }
          }

          thisV.setState({itemsStrgrouping:tabTr[0].outerHTML,$itemsStrgrouping:tabTr});
          const time01 = performance.now();
          console.log('Время разворачивания группировки '+secondstotime(time01,time00));
          console.log('Кол-во развернутых строк '+countUnwrap);
        });

        //событие сворачивания развернутых/несгруппированых строк
        $("div#root").on('click', "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td a.wrapTrOLAP",function() {
          const time00 = performance.now();
          const tabTr=thisV.state.$itemsStrgrouping,
                //tabTr=$("table.tableOLAP[id='"+thisV.props.obj.id+"'] tbody"),
                thisID=this.id,
                //tdStrName=$(tabTr).filter('tr.tr_name_col').find('td.td_str_name');
                tdStrName=$(tabTr).find('tr.tr_name_col td.td_str_name'),
                firstIDSubItog=$(tabTr).find('tr.tr_tab:first').find('td a.wrapTrOLAP,td a.unwrapTrOLAP').first()[0].id;
          //номер текущей группировки
          let i0;
          for (i0 = 0; i0 < tdStrName.length; i0++) {
            let tekID=tdStrName[i0].id;
            if ((!!thisV.state.strgrouping.onSubItog[tekID]) & (tekID===thisID)) {
                break;
            }
          }

          /*const tekTd=$(this).closest('td'),
                tekTrOld=$(tekTd).closest('tr');*/
          const tekTdTrue=$(this).closest('td'),
                tekTrOldTrue=$(tekTdTrue).closest('tr');
          //необходимо найти ячейку и строку в виртуальном DOM
          const tekTrOld=$(tabTr).find('tr:eq('+$(tekTrOldTrue).index()+')'),
                tekTd=$(tekTrOld).find('td:eq('+$(tekTdTrue).index()+')');
          let tekTr=tekTrOld;

          //считаем кол-во свернутых строк
          let countWrap=0;

          //находим подытог для выбранного блока, скрываем все строки внутри
          while ($(tekTr).length>0) {
            tekTr=$(tekTr).next();
            if ($(tekTr).is('[pritog][itogid="'+thisID+'"]')) {
                break;
            }
            else {
                //метод is(':visible') работает только для реального DOM, поэтому смотрим на стиле
                if ($(tekTr).attr('style').indexOf('display: none')===-1) {
                  $(tekTr).hide();
                  ++countWrap;
                }
            }
          }

          const tekTrNew=tekTrOld,
                tekTdNew=$(tekTd).clone()[0],
                tekTrNewTdFirstIndex=$(tekTd).index();

          let trRecover;
          if (firstIDSubItog!==thisID) {
            //восстанавливаем первую строку и кладем её в подытоги для дальнейшего возможного повторного раскрытия
            //для первого подытога восстанавливаем дальше при замене блока строк
            trRecover=$(tekTrOld).clone();
            //ищем последний подытог в строке, если раскрыт, то берем строку восстановления текущую,
            //если нет, то надо строку восстановления достать из найденного последнего подытога
            const allASubItog=$(trRecover).find('td:gt('+(tekTrNewTdFirstIndex)+') a.wrapTrOLAP,td:gt('+(tekTrNewTdFirstIndex)+') a.unwrapTrOLAP'),
                  lastASubItog=$(allASubItog).last(),
                  lastTdSubItog=$(lastASubItog).closest('td'),
                  lastTdSubItogIndex=$(lastTdSubItog).index(),
                  trRecoverLength=$(trRecover).find('td').length;
            $(allASubItog).remove();
            if ($(lastASubItog).is('.unwrapTrOLAP')) {
              //ищем последний подытог, там лежат данные для восстановления
              let subItogRecover=$(tekTrOld).next();
              while ((!$(subItogRecover).is('[pritog][itogid="'+lastTdSubItog[0].id+'"]')) & ($(subItogRecover).length>0)) {
                subItogRecover=$(subItogRecover).next();
              }
              if ($(subItogRecover).length>0) {
                  $(trRecover).find('td:gt('+(lastTdSubItogIndex-1)+')').remove();
                  let lastTdSubItogColspan=+$(lastTdSubItog).attr('colspan');
                  if (isNaN(lastTdSubItogColspan)) {
                      lastTdSubItogColspan=0;
                  }
                  else {
                      --lastTdSubItogColspan;
                  }
                  const subItogRecoverTd=$(subItogRecover).find('td');
                  $(subItogRecoverTd).filter(':gt('+($(subItogRecoverTd).length-(trRecoverLength+lastTdSubItogColspan-lastTdSubItogIndex)-1)+')').each(function(i,elem) {
                    const elemClone=$(elem).clone();
                    if ($(elemClone).is('.td_str_val')) {
                        $(elemClone).find('a.wrapTrOLAP,a.unwrapTrOLAP').remove();
                    }
                    $(trRecover).append(elemClone);
                  });
                  //не можем удалить выше, т.к. удаляем с помощью gt - не включает текущий индекс, не удаляем сразу все,
                  //т.к. может содержать те, которые нельзя удалять (подытог рангом выше)
                  $(trRecover).find('td.td_str_val[id="'+thisID+'"] a.wrapTrOLAP').remove();
              }
            }

          }

          let tdStrVal=$(tekTrNew).find('td.td_str_val').clone();
          $(tekTrNew).html(tekTr[0].innerHTML);
          const tekTrNewTdFirst=$(tekTrNew).find('td.td_str_val[id="'+thisID+'"]:first');
          $(tekTrNewTdFirst).html(tekTdNew.innerHTML)
                  .attr('colspan',(tdStrName.length-i0))
                  .attr('rowspan',1)
                  .find('a.wrapTrOLAP')
                    .removeClass('wrapTrOLAP')
                    .addClass('unwrapTrOLAP')
                    .html(String.fromCharCode(9658));
          for (var j = 0; j < tekTrNewTdFirstIndex; j++) {
            $(tekTrNew).find('td.td_str_val[id="'+thisID+'"]:first').before(tdStrVal[j]);
          }
          $(tekTr).hide();
          ++countWrap;
          const rowspanBefore=countWrap;
          //необходимо всем идущим до этого объединениям уменьшить rowspan
          for (var i4 = (i0-1); i4>=0; i4--) {
            let prevTr=$(tekTr).prev(),
                prevTrTd=$(prevTr).find('td.td_str_val[id="'+tdStrName[i4].id+'"]');
            //ищем ближашую подходящую строку
            while (($(prevTrTd).length===0) || ($(prevTr).is('[pritog]'))) {
              prevTr=$(prevTr).prev();
              if ($(prevTr).length>0) {
                prevTrTd=$(prevTr).find('td.td_str_val[id="'+tdStrName[i4].id+'"]');
              }
              else {
                break;
              }
            }
            if ($(prevTrTd).length>0) {
              let dopRowspan=+$(prevTrTd).attr('rowspan');
              if (!isNaN(dopRowspan)) {
                  const tekRowspan=dopRowspan-rowspanBefore;
                  $(prevTrTd).attr('rowspan',tekRowspan);
              }
            }
          }

          if (firstIDSubItog!==thisID) {
            //восстанавливаем первую строку и кладем её в подытоги для дальнейшего возможного повторного раскрытия
            //для первого подытога восстанавливаем дальше при замене блока строк
            $(tekTr).html(trRecover[0].innerHTML);
          }

          //ищем блок строк в начальном сгруппированном состоянии, чтобы заменить им аналогичные строки
          function deltaIndex(trIn,begIndex,endIndex) {
            //функция поиска строк в диапазоне между индексами, одновременное применение gt, lt не работает
            const result=[];
            $(trIn).each(function(i,elem) {
              if ((i>begIndex) & (i<endIndex)) {
                  result.push(elem);
              }
              else if (i===endIndex) {
                  return false;
              }
            });
            return result;
          }
          const tekTrOldIndex=$(tekTrOld).index(),
                tekTrIndex=$(tekTr).index();
          if ((tekTrIndex-tekTrOldIndex)>1) {
              let trIn=$(thisV.state.$itemsStrgroupingBeg).find('tr'),
                  dopRowRemove=0;
              if (firstIDSubItog===thisID) {
                  //для первого подытога можно просто заменить строку подытога, этого достаточно
                  dopRowRemove=1;
              }
              const blockBegin=$(deltaIndex(trIn,tekTrOldIndex,tekTrIndex+dopRowRemove)).clone();
              trIn=$(tabTr).find('tr');
              $(deltaIndex(trIn,tekTrOldIndex,tekTrIndex+dopRowRemove)).remove();
              $(tabTr).find('tr:eq('+tekTrOldIndex+'):first').after(blockBegin);
          }

          thisV.setState({itemsStrgrouping:tabTr[0].outerHTML,$itemsStrgrouping:tabTr});
          const time01 = performance.now();
          console.log('Время сворачивания группировки '+secondstotime(time01,time00));
          console.log('Кол-во свернутых строк '+countWrap);
        });

        if (!!this.props.obj.componentDidMount) {
            this.props.obj.componentDidMount(this);
        }
    }

    componentWillUnmount() {
      this._unmounted=true;
      window.removeEventListener('resize',this.onResize);
      if (!!this.resizeRaf) {
        cancelAnimationFrame(this.resizeRaf);
        this.resizeRaf=0;
      }
      if (!!this.props.obj.freeAction) {
        this.props.obj.freeAction.forEach((item) => {
          $("div#root").off(item.event, "table.tableOLAP[id='"+this.props.obj.id+"'] "+item.element);
        });
      }

      //события Drug and Drop
      $("div#root").off('dragstart', "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_pok_name,"+
                                    "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_str_name,"+
                                    "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_val_name,"+
                                    "a.TabOLAPPol[id='"+this.props.obj.id+"'],"+
                                    "ul.tableOLAP[id='"+this.props.obj.id+"'] li.liTableOLAP", this.dragStart);
      $("div#root").off('dragenter', "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_pok_name,"+
                                    "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_str_name,"+
                                    "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_val_name,"+
                                    "a.TabOLAPPol[id='"+this.props.obj.id+"'],"+
                                    "ul.tableOLAP[id='"+this.props.obj.id+"'] li.liTableOLAP", this.dragEnter);
      $("div#root").off('dragover', "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_pok_name,"+
                                    "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_str_name,"+
                                    "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_val_name,"+
                                    "a.TabOLAPPol[id='"+this.props.obj.id+"'],"+
                                    "ul.tableOLAP[id='"+this.props.obj.id+"'] li.liTableOLAP", this.dragOver);
      $("div#root").off('drop', "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_pok_name,"+
                                    "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_str_name,"+
                                    "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_val_name,"+
                                    "a.TabOLAPPol[id='"+this.props.obj.id+"']", this.dragDrop);
      $("div#root").off('click', "a.TabOLAPPol[id='"+this.props.obj.id+"']");

      //события контекстного меню
      $("div#root").off('contextmenu', "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td.td_val_name");
      $("div#root").off('change', ".divForTableOLAP[id='"+this.props.obj.id+"'] div.divContextMenu input[name='aggr']");

      //сортировка строк по клику
      $("div#root").off('click', "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td a.tab_sort_up");
      $("div#root").off('click', "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td a.tab_sort_unup");

      if ((!!this.props.obj.addRow) || (!!this.props.obj.deleteRow) || (!!this.props.obj.dopAction) || (!!this.props.obj.editRow) || (this.graf)) {
          //события панели
          if (!!this.props.obj.addRow) {
            $("div#root").off('click', ".divForTableOLAP[id='"+this.props.obj.id+"'] li.tableDBaddRow");
          }
          if (!!this.props.obj.editRow) {
              $("div#root").off('click', ".divForTableOLAP[id='"+this.props.obj.id+"'] li.tableDBeditRow");
          }
          if (!!this.props.obj.deleteRow) {
              $("div#root").off('click', ".divForTableOLAP[id='"+this.props.obj.id+"'] li.tableDBdeleteRow");
          }
          if (!!this.props.obj.dopAction) {
              $("div#root").off('click', ".divForTableOLAP[id='"+this.props.obj.id+"'] li.tableDBdopActionBlok");

              //$('main').unbind('scroll', this.panelScroll);

              this.props.obj.dopAction.forEach((item) => {
                $("div#root").off('click', ".divForTableOLAP[id='"+this.props.obj.id+"'] ul.tableDBdopAction.ul_cons.second-level li.tableDBdopAction[id='"+item.id+"']");
              })
          }

          //кнопка графика
          if (this.graf) {
            $("div#root").off('click', ".divForTableOLAP[id='"+this.props.obj.id+"'] li.table_graf");
          }
      }

      $("div#root").off('click', "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td a.unwrapTrOLAP");
      $("div#root").off('click', "table.tableOLAP[id='"+this.props.obj.id+"'] tbody tr td a.wrapTrOLAP");

      this.getDataAPI('onlyDelete');
    }

    componentDidUpdate(prevProps, prevState, snapshot) {
        if (getParamDiff(this.props.obj,prevProps.obj)) {
            if (!!this.state.tabname) {
              this.getDataAPI('preDelete');
            }
            else {
              this.getDataAPI();
            }
        }
        //строки таблицы могли смениться (DOM пересоздаётся только при смене html): обработчики строк и закреплённая шапка
        this.bindRowEvents();
        this.applyStickyHead();

        if (!!this.props.obj.componentDidUpdate) {
            this.props.obj.componentDidUpdate(this,prevProps, prevState, snapshot);
        }
    }

    //не компонент внутри render: иначе каждый setState пересоздавал бы DOM таблицы (и сбрасывал прокрутку)
    renderTable() {
      const id=this.props.obj.id,
            className=this.props.obj.className,
            ulBlock=this.getUlTabPol();
      const panelBlock=() => {
        if (this.prPanelMove) {
          return null;
        }
        if (this.isPanel()) {
          return <div className="TabOLAPPanelAction" dangerouslySetInnerHTML={{ __html:  this.panel[0].childNodes[0].innerHTML }}></div>;
        }
        else {
          return null;
        }
      }
      const tabOLAPPol=() => {
        if (this.prPanelMove) {
          return null;
        }
        else {
          if (this.state.countall>0) {
            return <div className="TabOLAPPol" dangerouslySetInnerHTML={{ __html:  ulBlock }}>
                   </div>
          }
          else {
            return null;
          }
        }
      }
      const dopBlockPok=() => {
        let prVis=false;
        if (!!!this.state.data.tab_pok) {
            prVis=true;
        }
        else if (this.state.data.tab_pok.length===0) {
          prVis=true;
        }
        if (!prVis) {
          return null;
        }
        else {
          return <div className="divTableOLAP td_pok_name" draggable="true" id={id}
                      style={{border:'1px solid black',
                              width: 'fit-content',
                              padding: '0.1em 0.3em',
                              borderRadius: '0.3em',
                              display: 'inline-block',
                              marginLeft: '3em'
                            }}
                      title={tx('olap.dropHere')}
                  >{tx('olap.pokDimension')}</div>;
        }
      }
      //строк загружено/всего и подгрузка следующей страницы (кроме прокрутки - кнопкой)
      const pagerBlock=() => {
        if ((this.pageSize===0) || (typeof this.state.rowsTotal!=='number')) {
          return null;
        }
        return <div className="divTableOLAPPager">
                 <span>{tx('olap.rowsShown',{n:this.state.rowsLoaded,total:this.state.rowsTotal})}</span>
                 {(this.state.loadingMore)?
                   <span className="olapPagerLoading">{tx('common.loading')}</span>
                   :((this.hasMorePages())?
                     <Button
                       size="sm"
                       variant="outline-primary"
                       disabled={this.state.prRun}
                       onClick={()=>{
                         this.getDataAPI(undefined,{append:true});
                       }}
                     >
                       {tx('olap.loadMore')}
                     </Button>
                     :null
                   )
                 }
               </div>;
      }
      let tabHtml;
      if (!!this.state.itemsStrgrouping) {
        tabHtml=this.state.itemsStrgrouping;
      }
      else {
        tabHtml=(this.pageSize>0)?this.state.itemsBase:this.state.items;
      }
      //область прокрутки: нужна для закреплённой шапки и подгрузки страниц при прокрутке
      const isScroll=((this.stickyHead) || (this.pageSize>0));
      return <div className="divForTableOLAP" id={id}>
                <div className="divContextMenu">
                </div>
                {panelBlock()}
                {tabOLAPPol()}
                {dopBlockPok()}
                <div
                  className={'divTableOLAPScroll'+((isScroll)?' olapScroll':'')}
                  ref={this.refScroll}
                  style={(isScroll)?{maxHeight:this.maxHeight}:undefined}
                  onScroll={(this.pageSize>0)?this.onScrollTable:undefined}
                >
                  <table
                    key={this.tableKey}
                    ref={this.refTable}
                    id={id}
                    className={'tableOLAP'+((this.stickyHead)?' olapStickyHead':'')+((!!className)?' '+className:'')}
                    dangerouslySetInnerHTML={{ __html:tabHtml }}
                  >
                  </table>
                </div>
                {pagerBlock()}
             </div>;
    }

    render() {
        return (
              <div>
                <AlertPlus ref={this.refAlertPlus}/>
                {(!!this.props.obj)?this.renderTable():null}
              </div>
        );
    }
}

export default TableOLAP;
