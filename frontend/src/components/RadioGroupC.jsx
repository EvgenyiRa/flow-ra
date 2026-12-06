import React from 'react';
import Form from 'react-bootstrap/Form';
import $ from 'jquery';

/**
 * @extends React.Component
 * @classdesc React.Component для улучшенного отображения переключателя (input radio) на основе <a href="https://react-bootstrap.netlify.app/forms/checks-radios/">react-bootstrap/Form.Check</a>
 * @property {object} state - состояния компонента
 * @property {undefined}  state.value - текущее выбранное значение (по умолчанию назначается первое из переменной списка возможных значений)
 * @property {undefined} defaultValue - выбранное значение по умолчанию
 * @property {object} options - массив значений к выбору
 * @property {undefined} options.value - ключ значения
 * @property {undefined} options.label - отображаемое значение
 * @property {boolean} options.disabled - признак использовать/не использовать для возможного выбора
 * @property {object} radioGroup - jquery-элемент для radioGroup
*/
class RadioGroupC extends React.Component {
  /**
   * @constructs
   * @param {object}  props - props компонента
   * @param {object}  props.obj - объект инициализации компонента
   * @param {string}  props.obj.id - id блока компонента
   * @param {string}  props.obj.name - наименование блока компонента
   * @param {string}  props.obj.label - label для блока компонента
   * @param {undefined}  props.obj.defaultValue - значение по умолчанию из data
   * @param {object}  props.obj.data  - передаваемый массив значений к выбору
   * @param {undefined} props.obj.data.value - ключ значения
   * @param {undefined} props.obj.data.label - отображаемое значение
   * @param {boolean} props.obj.data.disabled - признак использовать/не использовать для возможного выбора
   * @param {function}  props.obj.handleChange - функция для переопределения реакции на выбор значения переключателя
   * @param {object} props.obj.handleChange.event - событие вызвавшее реакцию
   * @param {object} props.obj.handleChange.thisV - текущий экземпляр компонента
   * @param {function}  props.obj.componentDidMount - переопределение componentDidMount (необязательный элемент)
   * @param {object}  props.obj.componentDidMount.thisV - текущий экземпляр компонента
   * @param {function}  props.obj.componentDidUpdate - переопределение componentDidUpdate (необязательный элемент)
   * @param {object}  props.obj.componentDidUpdate.thisV - текущий экземпляр компонента
   * @param {object}  props.obj.componentDidUpdate.prevProps - предыдущее значение props
   * @param {object}  props.obj.componentDidUpdate.prevState - предыдущее значение состояния компонента
   * @param {function}  props.obj.componentDidUpdate.snapshot - метод жизненного цикла getSnapshotBeforeUpdate() в случае наличия его реализации
   */
  constructor(props) {
      super(props);
      //console.log('props',props);
      if (typeof this.props.obj.defaultValue!=='undefined') {
          this.defaultValue=this.props.obj.defaultValue;
      }
      else {
          this.defaultValue=this.props.obj.data[0].value;
      }
      this.state = {
        value:this.defaultValue,
        styleDivRoot:(!!this.props.obj.styleDivRootDef)?this.props.obj.styleDivRootDef:undefined,
        styleFormLabel:(!!this.props.obj.styleFormLabelDef)?this.props.obj.styleFormLabelDef:undefined,
      };
      //checked={(el.value==this.state.value)?true:false}

      this.type='string';
      if (typeof this.props.obj.data[0].value==='number') {
          this.type='number';
      }
  }

  componentDidMount() {
      if (!!this.props.obj.componentDidMount) {
          this.props.obj.componentDidMount(this);
      }
  }

  componentDidUpdate(prevProps, prevState, snapshot) {
    if (!!this.props.obj.componentDidUpdate) {
        this.props.obj.componentDidUpdate(this,prevProps, prevState, snapshot);
    }
  }

  render() {
    const options = this.props.obj.data.map((el,index) =>{
      let disabled=false;
      if (this.props.obj?.readOnly===true) {
        disabled=true;  
      }
      else {
        if (typeof el.disabled==='boolean') {
          disabled=el.disabled;
        }
      }
      return <Form.Check
        type="radio"
        name={this.props.obj.name}
        id={this.props.obj.name+'_'+index}
        value={el.value}
        disabled={disabled}
        label={el.label}
        checked={(el.value===this.state.value)?true:false}
        onChange={(event) => {
          const chb=$(event.target);
          //анимация
          if (!$(chb).is('.change')) {
            $(chb).addClass('change');
            setTimeout(()=>{
              $(chb).removeClass('change')
            }, 1000);
          }
          if (!!this.props.obj.handleChange) {
              this.props.obj.handleChange(event,this)
          }
          else {
              this.setState(
                {value:(this.type==='number')?+event.target.value:event.target.value},
                ()=>{
                  if (!!this.props.obj.afterChange) {
                    this.props.obj.afterChange(this)
                  }
                }
              );
          }
        }}
      />
    });
    return (
      <div className={`divForRadioGroupBC mb-3${(this.props.obj?.readOnly===true)?' readOnly':''}`} style={this.state.styleDivRoot} id={this.props.obj.id}>
        <label htmlFor="basic-url" className="labelForInputBC" style={this.state.styleFormLabel}>{this.props.obj.label}</label>
        {options}
      </div>
    );
  }
}

export default RadioGroupC;
