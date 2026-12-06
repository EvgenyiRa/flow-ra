import React from 'react';

class ImgsByBlobs extends React.Component {
  constructor(props) {
      super(props);
      this.state = {
        blobs:(Array.isArray(props.obj.blobs))?props.obj.blobs:[]
      };
      //ссылки на изображения: blob -> url. Создаются один раз на blob (не на каждый рендер)
      //и освобождаются, когда blob убран из списка или компонент закрыт - иначе файлы оставались бы в памяти до перезагрузки
      this.urls=new Map();
  }

  getUrl(blob) {
    let url=this.urls.get(blob);
    if (url===undefined) {
      url=URL.createObjectURL(blob);
      this.urls.set(blob,url);
    }
    return url;
  }

  revokeUrls(keepBlobs) {
    for (const [blob,url] of this.urls) {
      if ((!keepBlobs) || (!keepBlobs.includes(blob))) {
        URL.revokeObjectURL(url);
        this.urls.delete(blob);
      }
    }
  }

  componentDidUpdate(prevProps,prevState) {
    if (prevState.blobs!==this.state.blobs) {
      this.revokeUrls(this.state.blobs);
    }
  }

  componentWillUnmount() {
    this.revokeUrls();
  }

  render() {
    //разметка - без вложенного компонента, объявленного в render: он пересоздавался бы (и перемонтировался) на каждый рендер
    if ((!Array.isArray(this.state.blobs)) || (this.state.blobs.length===0)) {
      return null;
    }
    return (
      <div className='imgsByBlobsRoot'>
        {this.state.blobs.map((blob,idx)=>{
          return <div class="imgBlock" key={idx}>
                    <div class="img">
                      <div class="actions">
                        <p>{blob.name}</p>
                      </div>
                      <img src={this.getUrl(blob)} style={{maxWidth:'100%',display:'inline-block'}}/>
                    </div>
                  </div>
        })}
      </div>
    );
  }
}

export default ImgsByBlobs;
