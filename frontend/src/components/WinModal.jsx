import React from 'react';

import Button from 'react-bootstrap/Button';
import Modal from 'react-bootstrap/Modal';
import {modalExitProps} from './modalExitGuard.js';
import {tx} from '../i18n.js';

class WinModal extends React.Component {
    constructor(props) {
        super(props);
        this.setModalShow = this.setModalShow.bind(this);
        this.setDefState = this.setDefState.bind(this);
        this.defState={
          modalShow:false,
          header:'',
          body:undefined,
          //подписи кнопок по умолчанию (undefined) - на текущем языке при отрисовке
          nextButtonLabel:undefined,
          cancelButtonLabel:undefined,
          nextButtonDisplay:'block',
          cancelButtonDisplay:'block',
          //кнопка "Далее": недоступна (например, пока идёт запрос) и id (для тестов)
          nextButtonDisabled:false,
          nextButtonId:undefined,
          handleButtonNext:undefined,
          handleButtonCancel:undefined,
          size:'xl',
          headerStyle:undefined,
          bodyStyle:undefined,
          footerStyle:{},
          footerInfo:undefined,
          bsPrefix:undefined,
          //доп. классы окна и подложки (например, чтобы показать окно поверх других слоёв)
          className:undefined,
          backdropClassName:undefined
        }
        this.state = {...this.defState,...this.props.obj};
    }

    setModalShow(value) {
      this.setState({modalShow: value});
    }

    setDefState(afterSetDefState) {
      this.setState(
        {...this.defState},
        ()=>{
          if (!!afterSetDefState) {
            afterSetDefState(this);
          };
        }
      );  
    }

    render() {
      var FooterInfo=()=>{
          if (!!this.state.footerInfo) {
            return <div className="footerInfo">{this.state.footerInfo}</div>;
          }
          else {
            return null;
          }
      };
        return (
          <Modal 
            {...modalExitProps}
            size={this.state.size} 
            show={this.state.modalShow}
            onHide={() =>{
              if (!!this.state.handleButtonCancel) {
                this.state.handleButtonCancel(this)
              }
              else {
                this.setDefState();
              }
            }}
            aria-labelledby="contained-modal-title-vcenter"
            bsPrefix={this.state.bsPrefix}
            className={this.state.className}
            backdropClassName={this.state.backdropClassName}
          >
            <Modal.Header closeButton style={this.state.headerStyle}>
              <Modal.Title id="contained-modal-title-vcenter">
                {this.state.header}
              </Modal.Title>
            </Modal.Header>
            <Modal.Body className="show-grid" style={(!!this.state.bodyStyle)?this.state.bodyStyle:{}}>
              {this.state.body}
            </Modal.Body>
            <Modal.Footer style={(typeof this.state?.footerStyle==='object')?this.state?.footerStyle:{}}>
              <FooterInfo/>
              <Button
                id={this.state.nextButtonId}
                disabled={this.state.nextButtonDisabled===true}
                onClick={() => {
                  if (!!this.state.handleButtonNext) {
                    this.state.handleButtonNext(this)
                  }
                }}
                style={{display:this.state.nextButtonDisplay}}
              >
                  {this.state.nextButtonLabel ?? tx('common.next')}
              </Button>
              <Button 
                onClick={() => {
                  if (!!this.state.handleButtonCancel) {
                    this.state.handleButtonCancel(this);
                  }
                  else {
                    this.setDefState();
                  }
                }}
                style={{display:this.state.cancelButtonDisplay}}
              >
                {this.state.cancelButtonLabel ?? tx('common.close')}
              </Button>
            </Modal.Footer>
          </Modal>
        );
    }
}

export default WinModal;
