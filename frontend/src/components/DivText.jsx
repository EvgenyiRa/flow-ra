import React from 'react';
import {getParamForAPI,getParamDiff} from '../system.js';
import {apiStr,waitApiMethod} from '../ws.js';

/**
 * @extends React.Component
 * @classdesc React.Component для отображения текста с заголовком
 * @property {object} state - состояния компонента
 * @property {string}  state.value - значение выводимого текста
 * @property {string}  state.header - текст заголовка
 * @property {string} id - id блока компонента (применяется для div верхнего уровня)
 * @property {object} divStyle - стиль для div верхнего уровня
 * @property {object} headerStyle - стиль для заголовка блока
 * @property {object} valueStyle - стиль выводимого текста (не заголовок)
*/
class DivText extends React.Component {
  /**
   * @constructs
   * @param {object}  props - props компонента
   * @param {object}  props.obj - объект инициализации компонента
   * @param {string}  props.obj.id - id компонента (применяется к div верхнего уровня)
   * @param {string=}  props.obj.header - текст заголовка
   * @param {object=}  props.obj.divStyle - стиль для div верхнего уровня
   * @param {object=}  props.obj.headerStyle - стиль для заголовка блока (значение по умолчанию {fontWeight: 800})
   * @param {object=}  props.obj.valueStyle - стиль выводимого текста (не заголовок, значение по умолчанию {margin:'0 0.5em'})
   * @param {string=}  props.obj.defaultValue - начальное значение текста
   */
  constructor(props) {
      super(props);
      this.state = {
        value:'',
        header:(!!this.props.obj.header)?this.props.obj.header:'',
        divStyle:(!!props.obj.divStyle)?!props.obj.divStyle:{}
      }
      if (!!this.props.obj.id) {
          this.id=this.props.obj.id
      }
      else {
          this.id='';
      }      
      if (!!props.obj.headerStyle) {
          this.headerStyle=props.obj.headerStyle;
      }
      else {
          this.headerStyle={fontWeight: 800};
      }
      if (!!props.obj.valueStyle) {
          this.valueStyle=props.obj.valueStyle;
      }
      else {
          this.valueStyle={margin:'0 0.5em'};
      }
      const typeDefault=typeof props.obj.defaultValue;
      if ((typeDefault==='number') || (typeDefault==='string')) {
        this.state.value=props.obj.defaultValue;
      }
  }

  getDataAPI(prevProps,getParamDiff) {
    if (!!this.props.obj.stateLoadObj) {
      if (this.props.obj.stateLoadObj.current!==null) {
        this.props.obj.stateLoadObj.current.handleShow();
      }
    }
    const thisV=this;
    var data = {params:{}};
    const parForAPI=getParamForAPI(thisV.props.obj);
    let prOk=true;
    if (!!thisV.props.obj.beforeGetAPI) {
        prOk=thisV.props.obj.beforeGetAPI(thisV,parForAPI,prevProps,getParamDiff);
    }
    if (prOk) {
      this.state.selectRow=undefined;
      this.state.selectRowFull=undefined;
      const setRes=async (res)=>{
        if (this._unmounted) {
          //ответ пришёл после размонтирования
          return;
        }
        if (!!this.props.obj.beforeSetData) {
            await this.props.obj.beforeSetData(thisV,res);
        }
        if (this._unmounted) {
          return;
        }
        if (Array.isArray(res)) {
          if (res.length>0) {
              this.setState({value:res[0]['TEXT']});
          }
        }
        if (!!this.props.obj.afterLoadData) {
            this.props.obj.afterLoadData(thisV,res);
        }
        if (!!this.props.obj.stateLoadObj) {
          if (this.props.obj.stateLoadObj.current!==null) {
            this.props.obj.stateLoadObj.current.handleHide();
          }
        }
      }
      const getApi=async ()=>{
        //console.log(apiStr);
        if (!!this.props.obj.apiMethod) {
          const res=await apiStr[thisV.props.obj.apiMethod](parForAPI);
          setRes(res);
        }
        else if (!!this.props.obj.apiDataFunc) {
            const res=await this.props.obj.apiDataFunc(this.props.obj.apiData,parForAPI,this);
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
    else if (!!this.props.obj.stateLoadObj) {
      if (this.props.obj.stateLoadObj.current!==null) {
        this.props.obj.stateLoadObj.current.handleHide();
      }
    }
  }

  componentDidMount() {
      if ((!!!this.props.obj.parParentID) & (!!this.props.obj.apiMethod)) {
          this.getDataAPI();
      }
      if (!!this.props.obj.componentDidMount) {
          this.props.obj.componentDidMount(this);
      }
  }

  componentDidUpdate(prevProps, prevState, snapshot) {
    // Популярный пример (не забудьте сравнить пропсы):
    //console.log(val.props);
    if (!!this.props.obj.parParentID) {
      if (getParamDiff(this.props.obj,prevProps.obj)) {
            this.getDataAPI(prevProps.obj,true);
      }
      else if ((!!this.props.obj.apiData) & (!!this.props.obj.apiDataFunc)  & (!!!this.props.obj.apiMethod)) {
          if (this.props.obj.apiData!==prevProps.obj.apiData) {
              this.getDataAPI(prevProps.obj,false);
          }
      }
    }
    if (!!this.props.obj.componentDidUpdate) {
        this.props.obj.componentDidUpdate(this,prevProps, prevState, snapshot);
    }
  }

  componentWillUnmount() {
    this._unmounted=true;
    if (!!this.props.obj.componentWillUnmount) {
      this.props.obj.componentWillUnmount(this);
    }
  }

  render() {
    const Header=()=>{
      if (this.state.header!=='') {
        return <span style={this.headerStyle} className="header">{this.state.header}</span>;
      }
      else {
        return null;
      }
    }
    const DivText=()=> {
      return <div  className="divText" id={ this.id } style={this.state.divStyle}>
                <Header/><span style={this.valueStyle} className="value">{this.state.value}</span>
            </div>
    };
    return (
        <DivText/>
    );
  }
}

export default DivText;
