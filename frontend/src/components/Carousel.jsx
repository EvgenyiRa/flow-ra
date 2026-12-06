import React from 'react';
import AlertPlus from './AlertPlus';
import Carousel from 'react-bootstrap/Carousel';

class CarouselComponent extends React.Component {
  constructor(props) {
    super(props);
    this.state = {
      activeIndex: 0,
      touchStartX: 0,
      items: props.obj.items || []
    };
    
    this.refAlertPlus = React.createRef();
    
    // Привязываем обработчики
    this.handleTouchStart = this.handleTouchStart.bind(this);
    this.handleTouchMove = this.handleTouchMove.bind(this);
    this.handleSelect = this.handleSelect.bind(this);
  }
  
  handleTouchStart(e) {
    this.setState({ touchStartX: e.touches[0].clientX });
  }
  
  handleTouchMove(e) {
    const { touchStartX, activeIndex, items } = this.state;
    
    if (!touchStartX) return;
    
    const touchCurrentX = e.touches[0].clientX;
    const diffX = touchStartX - touchCurrentX;
    
    // Определяем направление свайпа (минимальная дистанция 50px)
    if (Math.abs(diffX) > 50) {
      if (diffX > 0) {
        // Свайп влево - следующий слайд
        this.setState(prevState => ({
          activeIndex: (prevState.activeIndex + 1) % items.length,
          touchStartX: 0
        }));
      } else {
        // Свайп вправо - предыдущий слайд
        this.setState(prevState => ({
          activeIndex: (prevState.activeIndex - 1 + items.length) % items.length,
          touchStartX: 0
        }));
      }
    }
  }
  
  handleSelect(selectedIndex) {
    this.setState({ activeIndex: selectedIndex });
  }
  
  componentDidMount() {
    if (this.props?.obj?.componentDidMount) {
      this.props.obj.componentDidMount(this);
    }
  }

  componentDidUpdate(prevProps, prevState, snapshot) {
    if (this.props?.obj?.componentDidUpdate) {
      this.props.obj.componentDidUpdate(this, prevProps, prevState, snapshot);
    }
  }

  componentWillUnmount() {
    if (this.props?.obj?.componentWillUnmount) {
      this.props.obj.componentWillUnmount(this);
    }
  }

  render() {
    const { activeIndex, items } = this.state;
    
    return (
      <div
        onTouchStart={this.handleTouchStart}
        onTouchMove={this.handleTouchMove}
        style={{ touchAction: 'pan-y' }}
      >
        <AlertPlus ref={this.refAlertPlus}/>
        <Carousel 
          activeIndex={activeIndex} 
          onSelect={this.handleSelect}
          indicators={true}
          prevLabel={this.props?.obj?.prevLabel || ""}
          nextLabel={this.props?.obj?.nextLabel || ""}
          interval={this.props?.obj?.interval || null}
        >
          {items.map((item) => (
            <Carousel.Item key={item.id}>
              <img
                className="d-block"
                src={item.src}
                alt={item?.alt}
                style={{ userSelect: 'none' }}
              />
              {item.caption && (
                <Carousel.Caption>
                  <h3>{item?.caption?.title}</h3>
                  <p>{item?.caption?.text}</p>
                </Carousel.Caption>
              )}
            </Carousel.Item>
          ))}
        </Carousel>
      </div>
    );
  }
}

export default CarouselComponent;