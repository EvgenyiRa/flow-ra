import React from 'react';

import Modal from 'react-bootstrap/Modal';
import {modalExitProps} from './modalExitGuard.js';
import Spinner from 'react-bootstrap/Spinner';
import {tx} from '../i18n.js';

/**
 * @extends React.Component
 * @classdesc React.Component для отображения модального окна ожидания 
 * <a href="https://react-bootstrap.github.io/components/modal/">react-bootstrap/Modal</a>
 * @property {object} state - состояния компонента
 * @property {boolean}  state.modalShow - признак отображения модального окна (по умолчанию false)
 * @property {object}  state.body - содержимое тела модального окна
 * @property {function}  state.handleButtonCancel - функция переопределения действий при клике вне окна. По умолчанию, ничего не происходит
 * @property {function} setModalShow - скрытие/отображение модального окна
 * @property {boolean} setModalShow.val - новое значение состояния state.modalShow
 * @property {object}  props_obj - объект для корректной обработки props (в некоторых случаях может отсутстовать при создании компонента)
 * @property {string}  size - размер модального окна (по умолчанию "sm")
 * @property {function} handleShow - функция для отображения компонента
 * @property {function} handleHide - функция для скрытия компонента
 */
class CustomWaitWindow extends React.Component {
  /**
   * @constructs
   * @param {object}  props - props компонента
   * @param {object}  props.obj - объект инициализации компонента (необязательный элемент)
   * @param {string}  props.obj.size - переопределение размера модального окна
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
        this.handleShow = this.handleShow.bind(this);
        this.handleHide = this.handleHide.bind(this);
        this.defState={
          modalShow:(props?.obj?.show===true),
          size:'sm',
          body:undefined//текст по умолчанию - common.wait на текущем языке
        };
        this.state = {...this.defState};
        this.setModalShow = this.setModalShow.bind(this);
        //this.setDefState = this.setDefState.bind(this);
        if (!!!this.props.obj) {
            this.props_obj={};
        }
        else {
            this.props_obj=this.props.obj
        }
    }

    handleShow(txtIn,sizeIn) {
      this.setState({
        modalShow:true, 
        body:(typeof txtIn==='string')?txtIn:this.defState.body,
        size:(typeof sizeIn==='string')?sizeIn:this.defState.size,
      });
    }
  
    handleHide() {
      //this.setState({modalShow:false});
      this.setDefState();
    }
  
    setDefState() {
      this.setState({...this.defState});
    }

    setModalShow(val) {
      this.setState({modalShow: val});
    }

    componentDidMount() {
        if (!!this.props_obj.componentDidMount) {
            this.props_obj.componentDidMount(this);
        }
    }

    componentDidUpdate(prevProps, prevState, snapshot) {
      if (!!this.props_obj.componentDidUpdate) {
          this.props_obj.componentDidUpdate(this,prevProps, prevState, snapshot);
      }
    }

    render() {
        return (
          <Modal {...modalExitProps} size={this.state.size} show={this.state.modalShow}
                 onHide={() =>{
                           if (!!this.state.handleButtonCancel) {
                               this.state.handleButtonCancel(this)
                           }
                           else {
                               //this.setModalShow(false)
                           }
                         }}
                 aria-labelledby="contained-modal-title-vcenter"
                 centered
                 className="customWaitWindow"
          >
            <Modal.Body className="show-grid" style={{paddingLeft:'3em'}}>
              <div><Spinner animation="border" variant="primary"/>{this.state.body ?? tx('common.wait')}</div>
            </Modal.Body>
          </Modal>
        );
    }
}

export default CustomWaitWindow;
