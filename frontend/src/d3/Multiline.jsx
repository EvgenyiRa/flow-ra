import React from "react";
import * as d3 from "d3";
import {nest} from "d3-collection";

import {apiStr} from '../ws.js';
import {getParamForAPI,getParamDiff} from '../system.js';
import {chooseTimeFormat} from './common.js'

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

  let intervalId;

  React.useEffect(() => {
    if (typeof intervalId!=='undefined') {
      clearInterval(intervalId);
      intervalId=undefined;  
    }
    const getDataAPI=(prevProps)=> {
      if (obj.stateLoadObj.current!==null) {
        obj.stateLoadObj.current.handleShow();
      }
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
          const dateFormatDataType=typeof obj.x['dateFormatData'];
          obj.step=((typeof obj.step==='boolean') && (obj.step));                    
          if (dateFormatDataType==='string') {
            const parse = d3.timeParse(obj.x.dateFormatData);
            if (!obj.step) {
              data.forEach(function(d,i,arr) {
                arr[i].X_VALUE = parse(d.X_VALUE);
              });
            }
            else {
              //добавляем доп.точки для получения прямоугольников а не треугольников
              const newData=[];
              data[0].X_VALUE=parse(data[0].X_VALUE);
              const addOne=(i)=>{
                const d1={...data[i]};
                newData.push(d1);
                data[i+1].X_VALUE=parse(data[i+1].X_VALUE);
                const d2={...data[i+1]};
                d2.Y_VALUE = d1.Y_VALUE;
                newData.push(d2);
              }
              for (let i = 0; i < (data.length-1); i++) {
                addOne(i);  
              }
              newData.push({...data[data.length-1]});
              if (typeof obj['timeUpdSec']==='number') {
                const dEnd={...data[data.length-1]};
                dEnd.X_VALUE=new Date();
                newData.push(dEnd);
              }
              data=newData;
            }
          }

          //создаем группы на основе поля NAME
          if (data[0].hasOwnProperty('NAME')) {
            obj.dataGroup = nest().key(function(d) { return d.NAME; })
                                  .entries(data);
            //console.log('obj.dataGroup',obj.dataGroup);
          }
          else {
            obj.dataGroup = [{
              key:'oneLine',
              values:data
            }];  
          }

          if (!!obj.beforeSetData) {
              await obj.beforeSetData(obj,data);
          }          

          let series;
          if (data[0].hasOwnProperty('NAME')) {
            // Добавление легенды
            series= obj.dataGroup.map((el)=>
              ({yColumn: el.key, color: el.values[0].COLOR, yAxis: "rigth"})
            );
          }
          else {
            series= obj.dataGroup.map((el)=>
              ({yColumn: el.key, color: obj.x.color, yAxis: "rigth"})
            );  
          }

          // сдвигаем элемент g на 50 и 20
          var g = svg.append("g")
              .attr("transform", "translate(" + margin.left + "," + margin.top + ")");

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
          var y;
          if (!obj.step) {
            y= d3.scaleLinear()
              .rangeRound([chartHeight, 0]);
          }
          else {
            y = d3.scaleBand()
              .rangeRound([chartHeight, 0])
          }

          if (data[0].hasOwnProperty('NAME')) {    
            // Добавление легенды
            var legend = svg.append("g")
                          .attr("class", "legend")
                          .attr("height", chartHeight)
                          .attr("width", 200)
                          .attr("transform", "translate(30,30)");

              legend.selectAll('rect').data(series).enter()
                .append("rect")
                .attr("x", margin.left+chartWidth)
                .attr("y", function(d, i){
                  return (i-1) *20+margin.top;
                })
                .attr("width", 10).attr("height", 10)
                .style("fill", function(d) {return d.color; });

              legend.selectAll('text').data(series).enter()
                .append("text")
                .attr("x", margin.left+chartWidth+15)
                .attr("y", function(d, i){
                  return (i-1) *20 + margin.top+10;
                })
                .text(function(d) { return d.yColumn; });
          }

          // ф-я domain предназначена для того, что d3 узнал об объеме данных
          // когда они переданы scale функции
          // метод domain min и max значения
          const xExtrem = d3.extent(data, function(d) { return d.X_VALUE });
          x.domain(xExtrem);
          if (obj.step) {
            y.domain([0,1]);  
          }
          else {
            y.domain(d3.extent(data, function(d) { return d.Y_VALUE }));
          }
          
          if ((typeof obj.y.flAxis==='boolean') && (obj.y.flAxis)) {
            var yAxisGrid = d3.axisLeft(y)
              .tickSize(-(chartWidth))
              .tickFormat(''); // Удаляем форматирование текста, чтобы не отображать подписи к делениям          
            svg.append('g')
              .attr('class', 'y grid')
              .attr('transform', `translate(${margin.left},${margin.top})`)
              .call(yAxisGrid);
          }
          
          if ((typeof obj.x.flAxis==='boolean') && (obj.x.flAxis)) {
            var xAxisGrid = d3.axisBottom(x)
                .tickSize(-chartHeight) // Делает линии сетки равными высоте графика
                .tickFormat(''); // Убираем подписи к делениям
            svg.append('g')
              .attr('class', 'x grid')
              .attr('transform', `translate(${margin.left},${margin.top+chartHeight})`) // Перемещаем вниз графика
              .call(xAxisGrid);
          }
          
          let xTimeFormat,cTimeFormat;
          if (dateFormatDataType==='string') {
            cTimeFormat=chooseTimeFormat(xExtrem[0],xExtrem[1]);
            xTimeFormat=d3.timeFormat(cTimeFormat.formatMask);
          }
          var xTimeFormatForPoint = d3.timeFormat("%d.%m.%Y %H:%M:%S");
          //ось х
          g.append("g")
              .append("text")
              .attr("fill", "#000")
              .attr("transform", "translate("+chartWidth+"," + chartHeight + ")")
              .attr("dx", String(obj.x.name.length/2+0.5)+'em')
              .attr("dy", '-0.5em')
              .attr("text-anchor", "end")
              .text(obj.x.name);
          //деления
          if  (dateFormatDataType==='string') {
            g.append("g")
                .attr("transform", "translate(0," + chartHeight + ")")
                .call(d3.axisBottom(x).ticks(cTimeFormat.timeFormat,obj.x.step).tickFormat(xTimeFormat).tickSize(7))
                .selectAll("text")
                    .style("text-anchor", "end")
                    .attr("transform", "rotate(-65)");
          }
          else {
            g.append("g")
                .attr("transform", "translate(0," + chartHeight + ")")
                .call(d3.axisBottom(x))
                .selectAll("text")
                    .style("text-anchor", "end")
                    .attr("transform", "rotate(-65)");
          }

          //ось у
          var yAxisLeft;
          if (!obj.step) {
            yAxisLeft=d3.axisLeft(y); 
          }
          else {
            yAxisLeft=d3.axisLeft(y).tickFormat(d => d ? 'On' : 'Off');
          }
          g.append("g")
              .call(yAxisLeft)
              .append("text")
              .attr("fill", "#000")
              .attr("transform", "rotate(-90)")
              .attr("dy", "-0.7em")
              .attr("dx", String(obj.y.name.length/2+1)+"em")
              .attr("text-anchor", "end")
              .text(obj.y.name);

          // создаем линейнный график
          var line = d3.line()
              // обратите внимание, что мы передаем данные через scale методы (x, y)
              .x(function(d) { return x(d.X_VALUE)})
              .y(function(d) { return y(d.Y_VALUE)})          

          obj.dataGroup.forEach(function(data, i) {
              //линия графика
              if (!obj.step) {
                g.append("path")
                    .datum(data['values'])
                    .attr("fill", "none")
                    .attr("stroke", series[i].color)
                    .attr("stroke-linejoin", "round")
                    .attr("stroke-linecap", "round")
                    .attr("stroke-width", 1.7+(i-1)*0.3)
                    .attr("d", line);
              }
              else {
                g.append("path")
                  .datum(data['values'])
                  .attr("fill", "none")
                  .attr("stroke", series[i].color)
                  .attr("stroke-width", 1.7+(i-1)*0.3)
                  .attr("d", line) // Игнорируем NaN значения
                  .attr("transform", "translate(0, " + (chartHeight/4) + ")");
              }

              if (obj.step) {
                // Добавление заливки
                g.append("path")
                .datum(data['values'])
                .attr("fill", series[i].color)
                .attr("fill-opacity", 0.3)
                .attr("d", d3.area()
                    .x(d => x(d.X_VALUE))
                    .y0(d => y(0)) // Y0 всегда 0 для создания прямоугольной заливки
                    .y1(d => y(d.Y_VALUE))
                    .defined(d => !isNaN(d.Y_VALUE))) // Игнорируем NaN значения
                .attr("transform", "translate(0, " + (chartHeight/4) + ")");    
              }      

              // добавляем отметки к точкам
              g.selectAll(".stroke_"+i)
                  .data(data['values'])
                  .enter()
                  .append("circle")
                  .attr("stroke", series[i].color)
                  .attr("class", "stroke_"+i)
                  .attr("fill", "white")
                  .attr("id", function (d, i2) { return ((typeof d.ID==='number')?((!obj.step)?d.ID:(d.ID+'_'+i2)):(i+'_'+ i2)); })
                  .attr("r", (typeof obj.circleValRadius==='number')?obj.circleValRadius:(4+0.3*(i-1)))
                  .attr("stroke-width", 1.7+(i-1)*0.3)
                  .attr("cx", function(d) { return x(d.X_VALUE); })
                  .attr("cy", function(d) { return y(d.Y_VALUE)+((obj.step)?(chartHeight/4):0); });

              //подписи точек при наведении
              var labelsContainers = svg.selectAll("g.label_"+i)
                    .data(data['values'])
                    .enter()
                    .append("g")
                    .attr("class", "label_"+i)
                    .attr("transform", function (d) {
                        var lX = x(d.X_VALUE)+margin.left;
                        var lY = y(d.Y_VALUE)+margin.top-5+((obj.step)?(chartHeight/4):0);
                        return "translate(" + lX + ", " + lY + ")";
                    })
                    .attr("id", function (d, i2) { return "label_"+((typeof d.ID==='number')?((!obj.step)?d.ID:(d.ID+'_'+i2)):(i+'_'+ i2)); })
                    .style("display", "none")
                    .style("font",'12px "Helvetica Neue", Helvetica, Arial, sans-serif')
              /*labelsContainers.append("polygon")
                  .attr("points", "0,0 -5,-10 -50,-10 -50,-50 50,-50 50,-10 5,-10")
                  .style("fill", "#FFFFFF")
                  .style("stroke","#A64100")
                  .style("stroke-width","3");*/
              labelsContainers.append("text")
                  .attr("id", function (d, i2) { return "date" + i2; })
                  .attr("x", "0")
                  .attr("y", function (d) {
                      return -35;
                  })
                  .style("text-anchor", "middle")
                  .text(function (d) { return obj.x.name+": " + ((dateFormatDataType==='string')?xTimeFormatForPoint(d.X_VALUE):d.X_VALUE); });
              labelsContainers.append("text")
                  .attr("id", function (d, i2) { return "value" + i2; })
                  .attr("x", "0")
                  .attr("y", function (d) {
                      return -15;
                  })
                  .style("text-anchor", "middle")
                  .text(function (d) { return obj.y.name+": " + ((!obj.step)?d.Y_VALUE:(d.Y_VALUE)?'On':'Off'); });
              
              // Вычисляем максимальную ширину текстовых элементов
              var maxWidth = 0;

              labelsContainers.each(function() {
                // Для каждого контейнера меток
                d3.select(this).selectAll("text").each(function() {
                  // Для каждого текстового элемента внутри контейнера
                  var bbox = this.getBBox();
                  if (bbox.width > maxWidth) {
                    maxWidth = bbox.width;
                  }
                });
              });

              // Добавляем некоторый отступ к максимальной ширине для визуального комфорта
              var padding = 10;
              maxWidth += padding * 2; // Добавляем отступ с обеих сторон

              labelsContainers.insert("polygon", "text") // Вставляем полигон перед текстом
                .style("fill", "#FFFFFF")
                .style("stroke", "#A64100")
                .style("stroke-width", "3")
                .attr("points", function() {
                    var halfWidth = maxWidth / 2;
                    return `0,0 -5,-10 -${halfWidth},-10 -${halfWidth},-50 ${halfWidth},-50 ${halfWidth},-10 5,-10`;
                });
    
              svg.selectAll(".stroke_"+i).on("mouseenter", function (event) {
                  svg.select("#label_"+event.target.id).style("display", "block").raise();
              })
              svg.selectAll(".stroke_"+i).on("mouseleave", function (event) {
                  svg.select("#label_"+event.target.id).style("display", "none");
              });
              if (typeof obj.strokeClick==='function') {
                svg.selectAll(".stroke_"+i).on("click", function (event) {
                  console.log('click multiline',event.target.id);
                  obj.strokeClick(event,obj)
                });  
              }
          });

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
    if ((typeof obj['paramGroup']!=='undefined') && (getParamDiff(obj,prevProps))) {
        getDataAPI(prevProps);
    }
    else if ((typeof obj['paramGroup']==='undefined') && (typeof obj['apiMethod']==='string')) {
      getDataAPI(prevProps);
    }
    else if ((!!obj.apiData) && (!!obj.apiDataFunc) && (!!!obj.apiMethod)) {
        if (obj.apiData!==prevProps.apiData) {
            getDataAPI(prevProps);
        }
    }
    if (!!obj.componentDidUpdate) {
        obj.componentDidUpdate(obj,prevProps);
    }
    if (typeof obj['timeUpdSec']==='number') {
      // Установка интервала обновления графика
      intervalId = setInterval(()=>{
        getDataAPI(prevProps)
      }, obj.timeUpdSec*1000);
    }  
    // Функция очистки для интервала, вызывается при размонтировании компонента
    return () => clearInterval(intervalId);
  }, [obj.paramGroup]);

  return <svg ref={svgRef} width={width} height={height} />;
};

export default Multiline;
