import { useRef } from 'react';
import { useIntl } from 'react-intl';
import {tx} from '../i18n.js';
import Loading from '../components/Loading';
import AlertPlus from '../components/AlertPlus';
import ConfirmPlus from '../components/ConfirmPlus';
import Container from 'react-bootstrap/Container';
import Row from 'react-bootstrap/Row';
import Col from 'react-bootstrap/Col';
import {getAuth} from '../system.js';
import {ContactsView} from '../Aside';

import {api} from '../ws.js';

let keyAuth;

function BlockUsers() {
  const intl = useIntl();

  var refLoading=useRef(),
      refAlertPlus=useRef(),
      refConfirmPlus=useRef();
  
  var currUser=getAuth();  

  return (
    <div className="App">
      <div>
        <header style={{padding: '0 1rem'}}>
          <h1>
            {intl.formatMessage({ id: 'blockUsers' })}
          </h1>
        </header>
      </div>
      <Loading ref={refLoading} />
      <AlertPlus ref={refAlertPlus}/>
      <ConfirmPlus ref={refConfirmPlus}/>
      <Container fluid>
        <Row>
          <Col>
            <ContactsView
              obj={{
                currUser,
                itemsMethod:'chat.getBlockUsers',
                visInsDate:true,
                actions:[
                  {
                    label:tx('block.unblock'),
                    //style:{marginLeft:'0.3rem'},
                    func:(item,idx,thisV)=>{
                      refLoading.current.handleShow();
                      api.chat.unBlockUser(item.id).then((res)=>{
                        refLoading.current.handleHide();
                        if (res?.ok===true) {
                          thisV.state.items.splice(idx, 1);
                          thisV.setState({items:thisV.state.items});
                        }
                      });                        
                    }
                  }
                ]  
              }}
            />
          </Col>
        </Row>  
      </Container>
    </div>
  );
}

export default BlockUsers;
