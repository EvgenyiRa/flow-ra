import React,{ useState,useRef } from 'react';
import { useIntl } from 'react-intl';
import Loading from '../components/Loading';
import AlertPlus from '../components/AlertPlus';
import VideoChat from '../components/VideoChat';
import Container from 'react-bootstrap/Container';
import Row from 'react-bootstrap/Row';
import Col from 'react-bootstrap/Col';
/*import { format,startOfMonth } from 'date-fns';*/
import raVideoChat from '../img/raVideoChat.webp';


function VideoChatF() {
  return (
    <div class="image-container-vc">
      <img src={raVideoChat}/>
    </div>
  );
}

export default VideoChatF;
