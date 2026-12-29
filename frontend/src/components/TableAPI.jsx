import React from 'react';
import BootstrapTable from 'react-bootstrap-table-next';
import {getParamForAPI,getParamDiff} from '../system.js';
import {apiStr,waitApiMethod} from '../ws.js';
import useConnectionStore from '../store/connection';
import {tx} from '../i18n.js';

import addImg from '../img/add.png';
import editImg from '../img/edit.png';
import deleteImg from '../img/rep_del.png';
import actionsImg from '../img/actions.png';

import $ from 'jquery';

const escHtml=(v)=>String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');

class TableAPI extends React.Component {
    constructor(props) {
      super(props);
      //this.tableRef = React.createRef();
      this.getRowsByAPI = this.getRowsByAPI.bind(this);
      this.handleTableChange = this.handleTableChange.bind(this);      

      if (!!this.props.obj.selectRowProp) {
          this.selectRowProp={...this.props.obj.selectRowProp};
          //this.selectRowProp.selected=this.state.selectRow;
          if (!!this.props.obj.selectRowProp.onSelect) {
              this.selectRowProp.onSelect=(row, isSelect, rowIndex, e) => {
                  this.props.obj.selectRowProp.onSelect(row, isSelect, rowIndex, e, this);
              }
          }
          else {
              this.selectRowProp.onSelect=(row, isSelect, rowIndex, e) => {
                //переопределяем rowIndex, т.к. это индекс строки на текушей странице таблицы, а не во всех строках
                rowIndex=this.state.rows.findIndex(rowS => rowS[this.props.obj.keyField]===row[this.props.obj.keyField]); 
                if (this.selectRowProp.mode!=='radio') {
                  if (isSelect) {
                    this.setState((prevState) => ({
                      selectRow: (!Array.isArray(prevState.selectRow))? [rowIndex]:[...prevState.selectRow, rowIndex],
                      selectRowProp:(!Array.isArray(prevState.selectRowProp['selected']))? {...prevState.selectRowProp,...{selected:[row[this.props.obj.keyField]]}}:
                                                                                           {...prevState.selectRowProp,...{selected:[...prevState.selectRowProp.selected, row[this.props.obj.keyField]]}}
                    }));
                  } else {
                    this.setState((prevState) => ({
                      selectRow: prevState.selectRow.filter(x => x !== rowIndex),
                      selectRowProp:{...prevState.selectRowProp,...{selected:prevState.selectRowProp.selected.filter(x => x !== row[this.props.obj.keyField])}}
                    }));
                  }
                }
                else {
                  this.setState((prevState) => ({
                    selectRow: rowIndex,
                    selectRowProp:{...prevState.selectRowProp,...{selected:[row[this.props.obj.keyField]]}}
                  }));
                }
              }
          }
          if (!!this.props.obj.selectRowProp.onSelectAll) {
              this.selectRowProp.onSelectAll=(isSelect, rows, e) => {
                  this.props.obj.selectRowProp.onSelectAll(isSelect, rows, e, this);
              }
          }
          else {
              this.selectRowProp.onSelectAll=(isSelect, rows, e) => {
                if (isSelect) {
                  const indexs = rows.map((r,i) => i);
                  this.setState(() => ({
                    selectRow: indexs
                  }));
                } else {
                  this.setState(() => ({
                    selectRow: undefined
                  }));
                }
              }
          }
      }
      else {
          this.selectRowProp=undefined;
      }

      let pagination,paginationOptions;
      this.isDynamicLoad=(this.props.obj?.remote?.pagination===true);
      if (!!this.props.obj.paginationFactory) {
        if (!!this.props.obj.paginationOptions) {
          paginationOptions={...this.props.obj.paginationOptions};
          if (this.isDynamicLoad) {
            paginationOptions.page=1;
            paginationOptions.totalSize=0;
            paginationOptions.showTotal=true;
            paginationOptions.paginationTotalRenderer= (from, to, size) => (
              <span className="react-bootstrap-table-pagination-total">
                {tx('table.shownRows',{from,to,size})}
              </span>
            );
          }  
          if (!!this.props.obj.paginationOptions.onPageChange) {
              paginationOptions.onPageChange=(page, sizePerPage) => {
                  this.props.obj.paginationOptions.onPageChange(page, sizePerPage, this);
              }
          }
          if (!!this.props.obj.paginationOptions.onSizePerPageChange) {
              paginationOptions.onSizePerPageChange=(page, sizePerPage) => {
                this.props.obj.paginationOptions.onSizePerPageChange(sizePerPage, page, this);
              }
          }
          pagination=this.props.obj.paginationFactory(paginationOptions);
        }
        else {
          pagination=this.props.obj.paginationFactory();
        }
      }
      else {
        pagination=undefined;
      }

      this.state = {
        rows: (Array.isArray(props.obj.rows))?props.obj.rows:[],
        selectRow:undefined,
        columns:[...props.obj.columns].map((el)=>{return {...el}}),
        rowStyle:(!!props.obj.rowStyle)? props.obj.rowStyle:{},
        hiddenRowKeys:(!!props.obj.hiddenRowKeys)? props.obj.hiddenRowKeys:[],
        selectRowProp:this.selectRowProp,
        paginationOptions,
        pagination
      };
      this.pr_tableSQLdopAction_vis=false;
      this.ul_oda=undefined;
      this.panelScroll=() => {
        if (this.pr_tableSQLdopAction_vis) {
          var li_v=$(this.ul_oda).closest('li'),
              this_top=$(li_v).offset().top+30,
              this_left=$(li_v).offset().left+3;
          $(this.ul_oda).css({'left':this_left+'px','top':this_top+'px'});
        }
      }

      this.rowEvents={};
      if (!!this.props.obj.rowEvents) {
          this.rowEvents={...this.props.obj.rowEvents};
          if (!!this.rowEvents.onClick) {
              this.rowEvents.onClick=(e, row, rowIndex) => {
                  this.props.obj.rowEvents.onClick(e, row, rowIndex,this);
              }
          }
          if (!!this.rowEvents.onDoubleClick) {
              this.rowEvents.onDoubleClick=(e, row, rowIndex) => {
                  this.props.obj.rowEvents.onDoubleClick(e, row, rowIndex,this);
              }
          }
          if (!!this.rowEvents.onContextMenu) {
              this.rowEvents.onContextMenu=(e, row, rowIndex) => {
                  this.props.obj.rowEvents.onContextMenu(e, row, rowIndex,this);
              }
          }
          if (!!this.rowEvents.onMouseEnter) {
              this.rowEvents.onMouseEnter=(e, row, rowIndex) => {
                  this.props.obj.rowEvents.onMouseEnter(e, row, rowIndex,this);
              }
          }
          if (!!this.rowEvents.onMouseOver) {
              this.rowEvents.onMouseOver =(e, row, rowIndex) => {
                  this.props.obj.rowEvents.onMouseOver(e, row, rowIndex,this);
              }
          }
          if (!!this.rowEvents.onMouseOut) {
              this.rowEvents.onMouseOut =(e, row, rowIndex) => {
                  this.props.obj.rowEvents.onMouseOut(e, row, rowIndex,this);
              }
          }
      }              

      if (!!this.props.obj.filterFactory) {
          if (!!this.props.obj.filterFactoryIn) {
            this.filter=this.props.obj.filterFactory(this.props.obj.filterFactoryIn);
          }
          else {
            this.filter=this.props.obj.filterFactory();
          }          
      }
      else {
          this.filter=undefined;
      }

      if (!!this.props.obj.cellEditFactory) {
        if (!!this.props.obj.cellEditOptions) {
          this.cellEditOptions={...this.props.obj.cellEditOptions};
          if (!!this.cellEditOptions.onStartEdit) {
              this.cellEditOptions.onStartEdit=(row, column, rowIndex, columnIndex) => {
                this.props.obj.cellEditOptions.onStartEdit(row, column, rowIndex, columnIndex, this);
              }
          }
          if (!!this.cellEditOptions.beforeSaveCell) {
              this.cellEditOptions.beforeSaveCell=(oldValue, newValue, row, column, done) => {
                this.props.obj.cellEditOptions.beforeSaveCell(oldValue, newValue, row, column, done, this);
              }
          }
          if (!!this.cellEditOptions.afterSaveCell) {
              this.cellEditOptions.afterSaveCell=(oldValue, newValue, row, column) => {
                this.props.obj.cellEditOptions.afterSaveCell(oldValue, newValue, row, column, this);
              }
          }
          this.state.cellEdit=this.props.obj.cellEditFactory(this.cellEditOptions);
        }
        else {
            this.state.cellEdit=this.props.obj.cellEditFactory();
        }
      }
      else {
        this.state.cellEdit=undefined;
      }

      this.selectAfterChangeItems=(itemsIn)=>{
        if ((!!this.props.obj.selectRowProp) && (Array.isArray(this.state.selectRowProp.selected)) && (this.state.selectRowProp.selected.length>0) && (typeof this.state.selectRow==='undefined')) {
          if (this.selectRowProp.mode!=='radio') {
            this.state.selectRow=[];  
          }
          for (const key in itemsIn) {
            const item=itemsIn[key];                
            if (this.state.selectRowProp.selected.indexOf(item[this.props.obj.keyField])>-1) {
              if (this.selectRowProp.mode==='radio') {
                this.state.selectRow=key;                    
                if (!!this.props.obj.selectRowProp.onAfterSelect) {
                  this.props.obj.selectRowProp.onAfterSelect(item, true, key, undefined,this)
                }                    
                break;  
              }
              else {
                this.state.selectRow.push(key);
                if (!!this.props.obj.selectRowProp.onAfterSelect) {
                  this.props.obj.selectRowProp.onAfterSelect(item, true, key, undefined,this)
                }                                                                            
                if (this.state.selectRowProp.selected.length===this.state.selectRow.length)
                  break;  
              }
            }  
          } 
        }
        else if ((!!this.props.obj.selectRowProp) && (typeof this.props.obj.selectRowProp['selectedFirstRowDefault']==='boolean') && (this.props.obj.selectRowProp['selectedFirstRowDefault'])
            && ((!Array.isArray(this.state.selectRowProp.selected)) || (this.state.selectRowProp.selected.length===0)) 
            && (Array.isArray(itemsIn)) && (itemsIn.length>0)
           )
        {
          if (this.selectRowProp.mode==='radio') {
            this.state.selectRow=0;  
          }
          else {
            this.state.selectRow=[0];  
          }
          if (!!this.props.obj.selectRowProp.onAfterSelect) {
            this.props.obj.selectRowProp.onAfterSelect(itemsIn[0], true, 0, undefined,this)
          }
          this.setState((prevState) => ({
            selectRowProp:{...prevState.selectRowProp,...{selected:[itemsIn[0][this.props.obj.keyField]]}}
          }));
        }
        else if ((!!this.props.obj.selectRowProp) && (!!this.props.obj.selectRowProp.onAfterSelect)
            && ((!Array.isArray(this.state.selectRowProp.selected)) || (this.state.selectRowProp.selected.length===0)) 
            && ((!Array.isArray(itemsIn)) || (itemsIn.length===0))
           )
        {
          this.props.obj.selectRowProp.onAfterSelect(undefined, undefined, undefined, undefined,this);
        }
      }

      this.className='TableAPI';
      this.refActions=React.createRef();
      this.refActions.current={};
    }

    async getRowsByAPI(prevProps,page,sizePerPage,filterObj) {
      if (this.props.obj.stateLoadObj.current!==null) {
        this.props.obj.stateLoadObj.current.handleShow();
      }
      const thisV=this;
      const parForAPI=getParamForAPI(thisV.props.obj);
      let prOk=true;
      if (!!thisV.props.obj.beforeGetAPI) {
          prOk=await thisV.props.obj.beforeGetAPI(thisV,parForAPI,prevProps,page,sizePerPage,filterObj);
      }
      if ((prOk) && (!this._unmounted)) {
        const setRes=async (res)=>{
          if (this._unmounted) {
            //ответ пришёл после размонтирования таблицы (счётчик загрузки сбрасываем, если родитель ещё смонтирован)
            this.props.obj.stateLoadObj?.current?.handleHide?.();
            return;
          }
          var newState={};
          if (this.isDynamicLoad) {
            var newPaginationOptions={...this.state.paginationOptions};
            newPaginationOptions.sizePerPage=sizePerPage;
            newPaginationOptions.page=page;
            newPaginationOptions.filterObj=filterObj;
            //вместо {rows,totalSize} может прийти false (соединение закрыто) - показываем пустую таблицу, а не падаем
            newPaginationOptions.totalSize=(typeof res?.totalSize==='number')?res.totalSize:0;
            //в selectRow хранится индекс строки в пределах страницы отображаемой
            //если что-то поменялось, надо обнулить выбор
            var newSelectRowProp=undefined; 
            if (!!this.props.obj.selectRowProp) {
              newSelectRowProp={...this.state.selectRowProp};
              newSelectRowProp.selected=undefined;
            }
            newState={
              rows:(Array.isArray(res?.rows))?res.rows:[],
              paginationOptions:newPaginationOptions,
              pagination:this.props.obj.paginationFactory(newPaginationOptions),
              selectRow:undefined,
              selectRowProp:newSelectRowProp
            }
          }
          else {
            newState={
              rows:res
            }
          }  
          if (!!this.props.obj.beforeSetRes) {
            const resBSR=await this.props.obj.beforeSetRes(res,this);
            if (!this.isDynamicLoad) {
              if (Array.isArray(resBSR)) {
                newState.rows=resBSR;  
              }
            }
            else {
              newState=resBSR;
            }
            if (this._unmounted) {
              this.props.obj.stateLoadObj?.current?.handleHide?.();
              return;
            }
          }
          thisV.setState(newState,()=>{
            if (!!this.props.obj.afterLoadRows) {
              this.props.obj.afterLoadRows(this,res);
            }
            this.selectAfterChangeItems(res);
            if (this.props.obj.stateLoadObj.current!==null) {
              this.props.obj.stateLoadObj.current.handleHide();
            }
          });
        }
        const getApi=async ()=>{
          //console.log(apiStr);
          if (!!this.props.obj.apiMethod) {
            //console.log(apiStr);
            var paramsForAPI=[parForAPI];
            if (this.isDynamicLoad) {
              paramsForAPI.push(page,sizePerPage,filterObj); 
            }
            const res=await apiStr[thisV.props.obj.apiMethod](...paramsForAPI);
            setRes(res);
          }
          else if (!!this.props.obj.apiDataFunc) {
              const res=await this.props.obj.apiDataFunc(this.props.obj.apiData,parForAPI,this,prevProps);
              setRes(res);
          }
        }
        if ((typeof apiStr[thisV.props.obj.apiMethod]==='function') || (!!thisV.props.obj.apiDataFunc)) {
            getApi();
        }
        else if (typeof thisV.props.obj.apiMethod==='string') {
          //при офлайн-открытии PWA не блокируем экран ожиданием сети: данные загрузятся после переподключения
          if (useConnectionStore.getState().status==='offline') {
            this.props.obj.stateLoadObj?.current?.handleHide?.();
            return;
          }
          //метода ещё нет (ждём авторизации) - ожидание прекращается при размонтировании таблицы
          if (await waitApiMethod(thisV.props.obj.apiMethod,this)) {
            getApi();
          }
          else {
            this.props.obj.stateLoadObj?.current?.handleHide?.();
          }
        }

      }
      else if (this.props.obj.stateLoadObj.current!==null) {
        this.props.obj.stateLoadObj.current.handleHide();
      }
    }

    componentDidMount() {
        if (((!!!this.props.obj.parParentID) && (!!this.props.obj.apiMethod))
            || (this.props.obj.hasOwnProperty('getRowsForComponentDidMount'))
           ) 
        {
          var paramsForAPI=[];
          if (this.isDynamicLoad) {
            paramsForAPI=[
              undefined,
              1,
              this.state.paginationOptions?.sizePerPage || this.state.paginationOptions?.sizePerPageList[0]?.value
            ];
          }
          this.getRowsByAPI(...paramsForAPI);
        }
        let thisV=this;        
        //Добавляем панель действий если есть подъодящие элементы
        if ((!!this.props.obj.filterFactory) || (!!this.props.obj.addRow) || (!!this.props.obj.deleteRow)
            || (!!this.props.obj.dopAction) || (Array.isArray(this.props.obj.dopActionLine)) || (!!this.props.obj.editRow)) {
          const tabIdEsc=escHtml(this.props.obj.tab_id);
          const b_tab=$(document.getElementById(this.props.obj.tab_id)).closest('div.react-bootstrap-table');
          $(b_tab).prepend(`<ul class="ul_cons top-level" style="margin:0.3em 0 0.3em 0;padding: 0;" data-tab-id="${tabIdEsc}">`);
          var ul_v=$(b_tab).find('ul.ul_cons.top-level');
          if (!!this.props.obj.addRow) {
              $(ul_v).append(`<li id="${tabIdEsc}" class="li_cons li_cons_top tableSQLaddRow" style="background: none;">
                                  <a id="${tabIdEsc}" title="${escHtml((!!this.props.obj?.addRowTitle)?this.props.obj?.addRowTitle:tx('table.addRow'))}" class="tableSQLaddRow">
                                      <img src="`+addImg+`" style="height:1.8em;width:auto;">
                                  </a>
                              </li>`);
              var liTableSQLaddRow=$(ul_v).find('li.tableSQLaddRow');
              this.refActions.current.add=liTableSQLaddRow[0];
              $(liTableSQLaddRow).click(()=>thisV.props.obj.addRow(thisV));
          }
          if (!!this.props.obj.editRow) {
              $(ul_v).append(`<li id="${tabIdEsc}" class="li_cons li_cons_top tableSQLeditRow" style="background: none;">
                                  <a id="${tabIdEsc}" title="${escHtml((!!this.props.obj?.editRowTitle)?this.props.obj?.editRowTitle:tx('table.editRow'))}" class="tableSQLeditRow">
                                      <img src="`+editImg+`" style="height:1.8em;width:auto;">
                                  </a>
                              </li>`);
              var liTableSQLeditRow=$(ul_v).find('li.tableSQLeditRow');
              this.refActions.current.edit=liTableSQLeditRow[0];                
              $(liTableSQLeditRow).click(()=>thisV.props.obj.editRow(thisV));
          }
          if (!!this.props.obj.deleteRow) {
              $(ul_v).append(`<li id="${tabIdEsc}" class="li_cons li_cons_top tableSQLdeleteRow" style="background: none;margin-left: 0.3rem;">
                                  <a id="${tabIdEsc}" title="${escHtml((!!this.props.obj?.deleteRowTitle)?this.props.obj?.deleteRowTitle:tx('table.deleteRow'))}" class="tableSQLdeleteRow">
                                      <img src="`+deleteImg+`" style="height:1.8em;width:auto;">
                                  </a>
                              </li>`);
              var liTableSQLdeleteRow=$(ul_v).find('li.tableSQLdeleteRow');
              this.refActions.current.del=liTableSQLdeleteRow[0];                 
              $(liTableSQLdeleteRow).click(()=>thisV.props.obj.deleteRow(thisV));
          }
          if (Array.isArray(this.props.obj.dopActionLine)) {
            for (const dalOne of this.props.obj.dopActionLine) {
              const dalIdEsc=escHtml(dalOne.id);
              $(ul_v).append(`<li id="${dalIdEsc}" class="li_cons li_cons_top" style="background: none;margin-left: 0.3rem;">
                                  <a id="${dalIdEsc}" title="${escHtml(dalOne.title)}" class="tableSQLaddRow${(dalOne.hasOwnProperty('aClass'))?' '+escHtml(dalOne.aClass):''}">
                                      <img src="`+escHtml(dalOne.img.src)+`" style="${escHtml((dalOne.img.hasOwnProperty('style'))?dalOne.img.style:'height:1.8em;width:auto;')}">
                                  </a>
                              </li>`);
              const oneDAL=$(ul_v).find('li.li_cons_top').filter((_,el)=>(el.id===String(dalOne.id)));
              this.refActions.current[dalOne.id]=oneDAL[0];                
              $(oneDAL).click(()=>dalOne.click(thisV));  
            }
          }
          if (!!this.props.obj.dopAction) {
              $(ul_v).append(`<li id="${tabIdEsc}" class="li_cons li_cons_top tableSQLdopActionBlok" style="background: none;margin-left: 0.3rem;">
                                <img src="`+actionsImg+`" style="height:1.8em;width:auto;" title="${escHtml(tx('table.moreActions'))}">
                                <ul class="tableSQLdopAction ul_cons second-level"></ul>
                              </li>`);
              thisV.ul_oda=$(ul_v).find('ul.tableSQLdopAction');
              thisV.refActions.current.dopAction=thisV.ul_oda[0];  
              $(ul_v).find('li.li_cons.li_cons_top.tableSQLdopActionBlok').filter((_,el)=>(el.id===String(this.props.obj.tab_id))).click(function() {
                thisV.ul_oda=$(this).find('ul.tableSQLdopAction');
                thisV.refActions.current.dopAction=thisV.ul_oda[0];
                if (!$(thisV.ul_oda).is(':visible')) {
                    $(thisV.ul_oda).show();
                    var this_top=$(this).offset().top+30,
                        this_left=$(this).offset().left+3;
                    $(thisV.ul_oda).css({'left':this_left+'px','top':this_top+'px'});
                    thisV.pr_tableSQLdopAction_vis=true;
                }
                else {
                    $(thisV.ul_oda).hide();
                    thisV.pr_tableSQLdopAction_vis=false;
                }
              });

              //$('div#root').on('scroll','main',this.panelScroll);
              $('main').bind('scroll', this.panelScroll);

              var ul_sl=$(ul_v).find('ul.tableSQLdopAction.ul_cons.second-level');
              this.props.obj.dopAction.forEach((item) => {
                const itemIdEsc=escHtml(item.id);
                $(ul_sl).append(`<li class="li_cons tableSQLdopAction" id="${itemIdEsc}">
                                    <a id="${itemIdEsc}">${escHtml(item.label)}</a>
                                 </li>`);
                $(ul_sl).find('li.tableSQLdopAction').filter((_,el)=>(el.id===String(item.id))).click(()=>item.callback(thisV));
              })
          }
          if (!!this.props.obj.filterFactory) {
            //добавляем кнопку поиска, по-умолчанию скрываем все поля фильтрации
            var bt_label_prefix='th label.filter-label';
            var bt_label=$(b_tab).find(bt_label_prefix);
            $(ul_v).append(`<li id="${tabIdEsc}" class="li_cons li_cons_top tableSQLsearche">
              <button class="react-bootstrap-table-but-searche" type="button" title="${escHtml((!!this.props.obj?.filterFactoryTitle)?this.props.obj?.filterFactoryTitle:tx('table.search'))}" style="${escHtml((typeof this.props.obj.butSearcheStyle==='string')?this.props.obj.butSearcheStyle:'')}">&#128269;</button>
            </li>`);
            $(bt_label).hide();
            var liTableSQLsearche=$(ul_v).find('li.tableSQLsearche');
            this.refActions.current.searche=liTableSQLsearche[0];                 
            $(liTableSQLsearche).click(function(e) {
              if (!!thisV.props.obj?.filterFactoryClick) {
                thisV.props.obj.filterFactoryClick(e,bt_label,thisV); 
              }
              else {
                if ($(bt_label).first().is(':visible')) {
                    $(bt_label).hide();
                }
                else {
                    $(bt_label).show();
                }
              }
            });
            if (!!thisV.props.obj?.filterFactoryBlur) {
              $(b_tab).on("blur", bt_label_prefix, function(e) {
                thisV.props.obj.filterFactoryBlur(e,bt_label,thisV);
              });   
            }
          }
      }
      if (!!this.props.obj.componentDidMount) {
          this.props.obj.componentDidMount(this);
      }
    }

    componentWillUnmount() {
      //ожидание метода api и ответы сервера после размонтирования не применяются
      this._unmounted=true;
      if (!!this.props.obj.dopAction) {
          $('main').unbind('scroll', this.panelScroll);
      }
      if (!!this.props.obj.componentWillUnmount) {
        this.props.obj.componentWillUnmount(this);
      }
    }

    componentDidUpdate(prevProps, prevState, snapshot) {
        // Популярный пример (не забудьте сравнить пропсы):
        //console.log(this.props);
        if (getParamDiff(this.props.obj,prevProps.obj)) {
          var paramsForAPI=[prevProps.obj];
          if (this.isDynamicLoad) {
            paramsForAPI.push(
              1,
              this.state.paginationOptions?.sizePerPage || this.state.paginationOptions?.sizePerPageList[0]?.value
            );
          }
          this.getRowsByAPI(...paramsForAPI);
        }
        else if ((!!this.props.obj.apiData) & (!!this.props.obj.apiDataFunc) & (!!!this.props.obj.apiMethod)) {
            if (this.props.obj.apiData!==prevProps.obj.apiData) {
                this.getRowsByAPI(prevProps.obj);
            }
        }
        if (!!this.props.obj.componentDidUpdate) {
            this.props.obj.componentDidUpdate(this,prevProps, prevState, snapshot);
        }
    }

    handleTableChange = (type, newState) => {
      var { page, sizePerPage, filters } = newState;
      this.getRowsByAPI(
        undefined,
        ((type === 'pagination') && (this.state.paginationOptions.sizePerPage===sizePerPage)) ? page : 1, // при фильтрации — с 1-й страницы
        sizePerPage || this.state.paginationOptions.sizePerPage,
        filters // передаём все фильтры целиком
      );
    };

    render() {
      const NoDataIndication = () => (
        <div className="spinner">
          {tx('table.noData')}
        </div>
      );
        return (
              <BootstrapTable
                id={ this.props.obj.tab_id }
                data={this.state.rows}
                keyField={ this.props.obj.keyField}
                columns={ this.state.columns }
                classes={ this.props.obj.tableContainerClass}
                bodyClasses={ this.props.obj.bodyClasses}
                selectRow={ this.state.selectRowProp }
                pagination={ this.state.pagination }
                noDataIndication={ () => <NoDataIndication /> }
                filter={ this.filter }
                rowEvents={ this.rowEvents }
                rowStyle={ this.state.rowStyle }
                rowClasses={ this.props.obj.rowClasses }
                hiddenRows={ this.state.hiddenRowKeys }
                cellEdit={this.state.cellEdit}
                defaultSorted={this.props.obj.defaultSorted}
                remote={(typeof this.props.obj?.remote==='object')?this.props.obj.remote:false}
                onTableChange={this.handleTableChange}
              />
        );
    }
}

export default TableAPI;
