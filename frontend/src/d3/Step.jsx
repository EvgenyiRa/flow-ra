import React from "react";
import * as d3 from "d3";
import {nest} from "d3-collection";

import {apiStr} from '../ws.js';
import {getParamForAPI,getParamDiff} from '../system.js';

/**Набор данных по АПИ передается со строгим набором полей:
* Y_VALUE - значения по оси Y,
* X_VALUE - значения по оси X
* NAME - наименование линии (допустимо множество линий)
* COLOR - цвет линии
**/

const Multiline = ({ obj={} }) => {
  //console.log('obj',obj);
  const svgRef = React.useRef(null);
  const [prevProps, setPrevProps] = React.useState({});
  // to detect what line to animate we should store previous data state
  const { width, height, margin = {},legends=[] } = obj.dimensions;
  /*const svgWidth = width + margin.left + margin.right;
  const svgHeight = height + margin.top + margin.bottom;*/

  /*ширина графика*/
  const chartWidth = width - margin.right - margin.left;
  /*высота графика*/
  const chartHeight = height - margin.top - margin.bottom;

  const chooseTimeFormat=(minDate, maxDate)=> {
    const diffTime = maxDate - minDate; // Разница в миллисекундах
    const diffDays = diffTime / (1000 * 60 * 60 * 24); // Преобразование в дни
    const diffHours = diffTime / (1000 * 60 * 60); // Преобразование в часы
    const diffMinutes = diffTime / (1000 * 60); // Преобразование в минуты

    // Определение интервала на основе разницы
    if (diffDays > 365) {
        return d3.timeYear; // Больше года
    } else if (diffDays > 30) {
        return d3.timeMonth; // Больше месяца
    } else if (diffDays > 7) {
        return d3.timeWeek; // Больше недели
    } else if (diffDays > 1) {
        return d3.timeDay; // Больше дня
    } else if (diffHours > 1) {
        return d3.timeHour; // Больше часа
    } else if (diffMinutes > 1) {
        return d3.timeMinute; // Больше минуты
    } else {
        return d3.timeSecond; // В других случаях используем секунды
    }
}

  React.useEffect(() => {
    const getDataAPI=(prevProps)=> {
      if (obj.stateLoadObj.current!==null) {
        obj.stateLoadObj.current.handleShow();
      }
      const thisV=this;
      const parForAPI=getParamForAPI(obj);
      let prOk=true;
      if (!!obj.beforeGetAPI) {
          prOk=obj.beforeGetAPI(obj,parForAPI,prevProps);
      }
      if (prOk) {
        const setRes=async (data)=>{
          const svg = d3.select(svgRef.current);
          svg.selectAll("*").remove(); // Clear svg
          if (obj.stateLoadObj.current!==null) {
            obj.stateLoadObj.current.handleHide();
          }
          if ((!Array.isArray(data)) || (data.length===0)) {
            return false;
          }

          let xTimeFormat;
          const dateFormatDataType=typeof obj.x['dateFormatData'];
          if (dateFormatDataType==='string') {
            const parse = d3.timeParse(obj.x.dateFormatData);
            xTimeFormat=d3.timeFormat(obj.x.dateFormatAxis);
            data.forEach(function(d,i,arr) {
              arr[i].X_VALUE = parse(d.X_VALUE);
            });
          }

          if (!!obj.beforeSetData) {
              await obj.beforeSetData(obj,data);
          }
          
          // зададим scales (масштабирование), scaleTime, когда используется дата
          var x;
          if (dateFormatDataType==='string') {
             x= d3.scaleTime()
              .rangeRound([0, chartWidth]);
          }
          else {
            x = d3.scaleLinear()
                .rangeRound([0, chartWidth]);
          }

          // зададим scales (масштабирование) по оси Y
          var y = d3.scaleLinear()
              .rangeRound([chartHeight, 0]);

          // ф-я domain предназначена для того, что d3 узнал об объеме данных
          // когда они переданы scale функции
          // метод domain min и max значения
          const xExtrem = d3.extent(data, function(d) { return d.X_VALUE });
          x.domain(xExtrem);
          y.domain([0,1]);

          svg.append("g")
          .attr("transform", `translate(0,${height})`)
          .call(d3.axisBottom(x));

          svg.append("g")
          .call(d3.axisLeft(y).tickFormat(d => d ? 'On' : 'Off'));

          svg.append("path")
          .datum(data)
          .attr("fill", "none")
          .attr("stroke", "steelblue")
          .attr("stroke-width", 1.5)
          .attr("d", d3.line()
              .x(d => x(d.DateTime))
              .y(d => y(d.SensorStatus))
              .defined(d => !isNaN(d.SensorStatus))); // Игнорируем NaN значения

          // Добавление заливки
          svg.append("path")
          .datum(data)
          .attr("fill", "steelblue")
          .attr("fill-opacity", 0.3)
          .attr("d", d3.area()
              .x(d => x(d.DateTime))
              .y0(height)
              .y1(d => y(d.SensorStatus))
              .defined(d => !isNaN(d.SensorStatus))); // Игнорируем NaN значения

        }
        const getApi=async ()=>{
          //console.log(apiStr);
          if (!!obj.apiMethod) {
            //console.log(apiStr);
            const res=await apiStr[obj.apiMethod](parForAPI);
            setRes(res);
          }
          else if (!!obj.apiDataFunc) {
              const res=await obj.apiDataFunc(obj.apiData,parForAPI,this,prevProps);
              setRes(res);
          }
        }
        if ((typeof apiStr[obj.apiMethod]==='function') || (!!obj.apiDataFunc)) {
            getApi();
        }
        else if (typeof obj.apiMethod==='string') {
            const timerId = setInterval(() => {
              if (typeof apiStr[obj.apiMethod]==='function') {
                clearInterval(timerId);
                getApi();
              }
            }, 100);
        }
      }
      else if (obj.stateLoadObj.current!==null) {
        obj.stateLoadObj.current.handleHide();
      }
      setPrevProps(obj);
    }
    if (getParamDiff(obj,prevProps)) {
        getDataAPI(prevProps);
    }
    else if ((!!obj.apiData) & (!!obj.apiDataFunc) & (!!!obj.apiMethod)) {
        if (obj.apiData!==prevProps.apiData) {
            getDataAPI(prevProps);
        }
    }
    if (!!obj.componentDidUpdate) {
        obj.componentDidUpdate(obj,prevProps);
    }
  }, [obj.paramGroup]);

  return <svg ref={svgRef} width={width} height={height} />;
};

export default Multiline;
