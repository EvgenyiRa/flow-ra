import React from 'react';
import Form from 'react-bootstrap/Form';
import $ from 'jquery';

/**
 * @extends React.Component
 * @classdesc React.Component для улучшенного отображения и взаимодействия с input checkbox на основе <a href="https://react-bootstrap.netlify.app/forms/checks-radios/">react-bootstrap/Form.Check</a>
 * @property {object} state - состояния компонента
 * @property {boolean}  state.checked - значение checked (по умолчанию false)
 * @property {object}  state.formControlLabelStyle - переопределение стилей для используемого checkbox (по умолчанию {})
 * @property {boolean}  state.disabled - отключить изменение состояния checkbox (по умолчанию false)
 */
class CheckboxC extends React.Component {
  /**
   * @constructs
   * @param {object}  props - props компонента
   * @param {object}  props.obj - объект инициализации компонента
   * @param {string} props.obj.id - id для checkbox
   * @param {string} props.obj.label - label для checkbox
   * @param {boolean}  props.obj.defaultChecked - значение по умолчанию (если не задано то true)
   * @param {object}  props.obj.formControlLabelStyle - переопределение стилей для используемого checkbox (если не задано, то {})
   * @param {boolean}  props.obj.disabledDefault - отключить изменение состояния checkbox по умолчанию (если не задано то false)
   * @param {function}  props.obj.componentDidMount - переопределение componentDidMount
   * @param {object}  props.obj.componentDidMount.thisV - текущий экземпляр компонента
   * @param {function}  props.obj.componentDidUpdate - переопределение componentDidUpdate
   * @param {object}  props.obj.componentDidUpdate.thisV - текущий экземпляр компонента
   * @param {object}  props.obj.componentDidUpdate.prevProps - предыдущее значение props
   * @param {object}  props.obj.componentDidUpdate.prevState - предыдущее значение состояния компонента
   * @param {function}  props.obj.componentDidUpdate.snapshot - метод жизненного цикла getSnapshotBeforeUpdate() в случае наличия его реализации
   * @param {function} props.obj.onChange - переопределение функции обработки изменения состояния checked
   * @param {object} props.obj.onChange.event - событие, вызвавшее изменение состояния checked
   * @param {object} props.obj.onChange.thisV - текущий экземпляр компонента
   */
  constructor(props) {
      super(props);
      //console.log('props',props);
      this.type=(!!this.props.obj.type)?this.props.obj.type:"checkbox";
      this.classDivRoot="mb-3 divRootCheckbox"
      this.state = {
        checked:(typeof this.props.obj.defaultChecked==='boolean')?this.props.obj.defaultChecked:true,
        formControlInputStyle:(typeof this.props.obj.formControlInputStyle==='object')?this.props.obj.formControlInputStyle:{},
        formControlLabelStyle:(typeof this.props.obj.formControlLabelStyle==='object')?this.props.obj.formControlLabelStyle:{},
        disabled:(typeof this.props.obj.disabledDefault==='boolean')?this.props.obj.disabledDefault:false,
        textValid:(typeof this.props.obj.textValid==='string')?this.props.obj.textValid:undefined,
        textInvalid:(typeof this.props.obj.textInvalid==='string')?this.props.obj.textInvalid:undefined
      };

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
    const labelStyle={...this.state.formControlLabelStyle};
    if (!this.state.disabled) {
        labelStyle.cursor='pointer';
    }
    return (
      <div key={this.props.obj.id} className={this.classDivRoot} style={this.props.obj.styleDivRoot}>
          <Form.Check type={this.type} id={this.props.obj.id}>
            <Form.Check.Input
              type={this.type}
              style={this.state.formControlInputStyle}
              title={this.props.obj.title}
              isValid={(!!this.state.textValid)?true:false}
              isInvalid={(!!this.state.textInvalid)?true:false}
              disabled={this.state.disabled}
              checked={this.state.checked}
              onChange={(event) => {
                const chb=$(event.target);
                //анимация
                if (!$(chb).is('.change')) {
                  $(chb).addClass('change');
                  setTimeout(()=>{
                    $(chb).removeClass('change')
                  }, 1000);
                }
                if (!!this.props.obj.onChange) {
                  this.props.obj.onChange(event,this)
                }
                else {
                  this.setState({checked:event.target.checked})
                }
              }}
            />
            <Form.Check.Label style={labelStyle}>{this.props.obj.label}</Form.Check.Label>
            <Form.Control.Feedback type={(!!this.state.textValid)?'valid':(!!this.state.textInvalid)?'invalid':'valid'}>
              {(!!this.state.textValid)?this.state.textValid:(!!this.state.textInvalid)?this.state.textInvalid:''}
            </Form.Control.Feedback>
          </Form.Check>
      </div>
    );
  }
}

export default CheckboxC;
