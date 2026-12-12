import React from 'react';
import Multiselect from 'react-bootstrap-multiselect';
import {getParamForAPI,getParamDiff} from '../system.js';
import 'react-bootstrap-multiselect/css/bootstrap-multiselect.css';
import {apiStr,waitApiMethod} from '../ws.js';
import {tx,txs} from '../i18n.js';

class MultiselectAPI extends React.Component {
  constructor(props) {
      super(props);
      this.handleDropdownHidden = this.handleDropdownHidden.bind(this);
      this.handleChange = this.handleChange.bind(this);
      this.handleSelectAll = this.handleSelectAll.bind(this);
      this.handleDeselectAll = this.handleDeselectAll.bind(this);
      this.handleSetCheckeds = this.handleSetCheckeds.bind(this);
      this.optionsDef= [{'value':-888,'label':tx('ms.noValues')}];
      this.multiple=false;
      if (typeof props.obj.multiple==='boolean') {
          this.multiple=props.obj.multiple;
      }
      this.state = {
        options:this.optionsDef,
        checkedOptions: undefined,
        styleBMC:(!!this.props.obj.styleBMC)?this.props.obj.styleBMC: undefined
      }
      this.getOptionsByAPI = this.getOptionsByAPI.bind(this);
  }

  handleChange(option, checked) {
    const optionValue=(this.typeValue==='number')?+option[0].value:option[0].value;
    if (checked) {
      if (!this.multiple) {
        this.state.checkedOptions=optionValue;
        //для единичного выбора обрабатываем изменение параметров формы здесь
        if ((!!this.props.obj.parChealdID) & (!!this.props.obj.setParamGroup) & (!!this.props.obj.paramGroup)) {
          let newObj = { ...this.props.obj.paramGroup };
          newObj[this.props.obj.parChealdID]=optionValue;
          this.props.obj.setParamGroup(newObj);
        }
      }
      else {
        if (this.state.checkedOptions===undefined) {
          this.state.checkedOptions=[optionValue];
        }
        else {
          this.state.checkedOptions=[...this.state.checkedOptions, optionValue];
      }
      }
    }
    else {
      if (this.multiple) {
        this.state.checkedOptions=this.state.checkedOptions.filter(x => x !== optionValue);
      }
    }
    if (!!this.props.obj.handleChange) {
        this.props.obj.handleChange(option, checked, this);
    }
  }

  handleSetCheckeds(value) {
    const newOptions=this.state.options.map((el)=>({...el}));
    let nextChecked=value;
    if (!this.multiple) {
      newOptions.forEach((item, i) => {
          delete newOptions[i].selected;
          if (item.value===value) {
              newOptions[i].selected=true;
          }
      });
    }
    else {
      const vals=(Array.isArray(value))?[...value]:[],
            valSet=new Set(vals);
      nextChecked=vals;
      newOptions.forEach((item, i) => {
          delete newOptions[i].selected;
          if (valSet.has(item.value)) {
            newOptions[i].selected=true;
          }
      });
    }
    this.setState({
      options:newOptions,
      checkedOptions:nextChecked
    });
    if ((!!this.props.obj.paramGroup) & (!!this.props.obj.setParamGroup)) {
      let newObj = { ...this.props.obj.paramGroup };
      newObj[this.props.obj.parChealdID]=nextChecked;
      this.props.obj.setParamGroup(newObj);
    }
  }

  getOptionsByAPI(prevProps,getParamDiff) {
    if ((typeof this.props.obj.stateLoadObj==='object') && (this.props.obj.stateLoadObj.current!==null)) {
      this.props.obj.stateLoadObj.current.handleShow();
    }
    const thisV=this;
    const parForAPI=getParamForAPI(thisV.props.obj);
    let prOk=true;
    if (!!thisV.props.obj.beforeGetAPI) {
        prOk=thisV.props.obj.beforeGetAPI(thisV,parForAPI,prevProps,getParamDiff);
    }
    if (prOk) {
      const setRes=(res)=>{
        if (this._unmounted) {
          //ответ пришёл после размонтирования
          return;
        }
        const afterSetRes=()=>{
          if ((!!this.props.obj.paramGroup) & (!!this.props.obj.setParamGroup)) {
            const newObj = { ...this.props.obj.paramGroup };
            newObj[this.props.obj.parChealdID]=this.state.checkedOptions;
            this.props.obj.setParamGroup(newObj);
          }
          if (!!this.props.obj.afterLoadData) {
              this.props.obj.afterLoadData(this,res);
          }
          if ((typeof this.props.obj.stateLoadObj==='object') && (this.props.obj.stateLoadObj.current!==null)) {
            this.props.obj.stateLoadObj.current.handleHide();
          }
        }
        const setDefault=()=>{
          this.typeValue='number'
          if (!this.multiple) {
            this.state.checkedOptions=this.optionsDef[0].value;
          }
          else {
            this.state.checkedOptions=[];
          }
          this.setState(
            {
              options:this.optionsDef
            },
            ()=>{
              afterSetRes();
            }
          );          
        }
        let selectedDefault;        
        if (Array.isArray(res)) {
          //подписи из БД могут быть ключами messages.js (db.*, например права) - переводим
          res=res.map((el)=>(((typeof el==='object') && (el!==null) && (typeof el.label==='string'))?{...el,label:txs(el.label)}:el));
          if (res.length>0) {
              this.typeValue=((typeof res[0].value==='number')?'number':'string')
              if (!this.multiple) {
                  selectedDefault=res[0];
                  //если присутствует поле selected
                  if (typeof res[0].selected!=='undefined') {
                    for (var i = 0; i < res.length; i++) {
                      if (+res[i].selected===1) {
                        selectedDefault=res[i];
                        break;
                      }
                    }
                  }
                  this.state.checkedOptions=selectedDefault.value;
              }
              else {
                  selectedDefault=[];
                  //если присутствует поле selected
                  if (typeof res[0].selected!=='undefined') {
                    for (var i = 0; i < res.length; i++) {
                      if (+res[i].selected===1) {
                        selectedDefault.push(res[i].value);
                      }
                    }
                  }
                  this.state.checkedOptions=selectedDefault;
              }
              this.setState(
                {options:res},
                ()=>{
                  afterSetRes();
                }
              );              
          }
          else {
              setDefault();
          }
        }
        else {
          setDefault();
        }        
      }
      const getApi=async ()=>{
        //console.log(apiStr);
        if (!!this.props.obj.apiMethod) {
          const res=await apiStr[thisV.props.obj.apiMethod](parForAPI);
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
          //метода ещё нет (ждём авторизации) - ожидание прекращается при размонтировании
          waitApiMethod(thisV.props.obj.apiMethod,this).then((isOk)=>{
            if (isOk) {
              getApi();
            }
          });
      }

    }
    else if ((typeof this.props.obj.stateLoadObj==='object') && (this.props.obj.stateLoadObj.current!==null)) {
      this.props.obj.stateLoadObj.current.handleHide();
    }

  }

  componentDidMount() {
      if ((!!!this.props.obj.parParentID) & (!!this.props.obj.apiMethod)) {
          this.getOptionsByAPI();
      }
      if (!!this.props.obj.componentDidMount) {
          this.props.obj.componentDidMount(this);
      }
  }

  componentWillUnmount() {
    //ожидание метода api и ответы сервера после размонтирования не применяются
    this._unmounted=true;
  }

  componentDidUpdate(prevProps, prevState, snapshot) {
    //if (getParamDiff(this.props.obj.paramGroup,prevProps.obj.paramGroup,this.props.obj.parParentID)) {
    if (getParamDiff(this.props.obj,prevProps.obj)) {
          this.getOptionsByAPI(prevProps.obj,true);
    }
    else if ((!!this.props.obj.apiData) & (!!this.props.obj.apiDataFunc)  & (!!!this.props.obj.apiMethod)) {
        if (this.props.obj.apiData!==prevProps.obj.apiData) {
            this.getOptionsByAPI(prevProps.obj,false);
        }
    }
    if (!!this.props.obj.componentDidUpdate) {
        this.props.obj.componentDidUpdate(this,prevProps, prevState, snapshot);
    }
  }

  handleDropdownHidden() {
    if ((!!this.state.checkedOptions) & (this.multiple)) {
      //запоминаем выбранное при скрытии списка выбора только для множественного выбора,
      //для единичного выбора событие срабатывает до события handleChange, поэтому для него здесь изменять параметры формы не своевременно
      if ((!!this.props.obj.parChealdID) & (!!this.props.obj.setParamGroup) & (!!this.props.obj.paramGroup)) {
          let newObj = { ...this.props.obj.paramGroup };
          newObj[this.props.obj.parChealdID]=this.state.checkedOptions;
          this.props.obj.setParamGroup(newObj);
      }
    }
    if (!!this.props.obj.handleDropdownHidden) {
      this.props.obj.handleDropdownHidden(this);
    }
  }

  handleSelectAll() {
    let value=[];
    this.state.options.forEach(function(item) {
      value.push(item.value);
    })
    this.setState({checkedOptions:value});
  }

  handleDeselectAll() {
    this.setState({checkedOptions:[]});
  }

  render() {
    return (
      <div className="bootstrapMultiselectContainer" id={this.props.obj.divID} style={this.state.styleBMC}>
        <label className="labelForBootstrapMultiselect">{ this.props.obj.label }</label>
        <Multiselect
          data={this.state.options}
          includeSelectAllOption={true}
          enableFiltering={true}
          enableCaseInsensitiveFiltering={true}
          templates= {{filterClearBtn: '<span class="input-group-btn"><button class="btn btn-default multiselect-clear-filter" type="button">&#128269;</button></span>'}}
          onChange={this.handleChange}
          filterPlaceholder={tx('common.search')}
          multiple={ this.multiple }
          selectAllText={tx('ms.selectAll')}
          nonSelectedText={tx('ms.noneSelected')}
          onDropdownHidden={ this.handleDropdownHidden }
          allSelectedText={tx('ms.allSelected')}
          onSelectAll={ this.handleSelectAll }
          onDeselectAll={ this.handleDeselectAll }
          nSelectedText={tx('ms.nSelected')}
          id={this.props.obj.id}
        />
      </div>
    );
  }
}

export default MultiselectAPI;
