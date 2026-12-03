import React from 'react'
import { Group, Rect, Shape } from 'react-konva'
import {
  BACK_REST_WIDTH,
  BACKREST_PILLOW_SIZE,
  MAIN_SHAPE_COLOR,
  MAIN_SHAPE_SHADOW_COLOR,
  METRIC_SIZE,
  SHADOW_WIDTH,
  STANDART_PILLOW_SIZE,
} from './constants'
import { HorizontalMetric, VerticalMetric } from './MetricLines'

import Gizmo from '../Gizmo'
import PillowComponent from './PillowComponent'
import { diagGeometryL, diagIconL, diagPillowsL, diagShadowL } from './cornerDiagGeometry'
import { ArrowComponent } from './ArrowComponent'
import { DoubleArrowComponent } from './DoubleArrowComponent'
import { MechanicAndElectricArrows } from './BackrestTypeIcons'

/**
 * CORNERDIAGR: rectangular corner module (optional cut on the front corner via corner_part_length) with a backrest that is a
 * rectangle rotated 45 degrees across the top-right corner; seat in front of it, the triangle behind it is frame only.
 * Geometry: see cornerDiagGeometry.ts.
 */

export const getDefaultSettings = () => {
  return {
    dimensions: {
      width: 100,
      length: 100,
      armrestPosition: '',
      backrest_width: BACK_REST_WIDTH,
      corner_radius: 0,

      number_of_big_pillows: 0,
      number_of_small_pillows: 0,
      spread_of_small_pillows: 60,
      spread_of_big_pillows: 60,
      size_of_big_pillow: STANDART_PILLOW_SIZE,
      size_of_pillow: STANDART_PILLOW_SIZE,
    },
    changeableProperties: {
      width: true,
      height: true,
      length: true,
      seat_height: false,
      armrest_width: false,
      backrest_width: true,
      corner_part_length: true,

      number_of_big_pillows: true,
      size_of_big_pillow: true,
      backrest_type: true,
    },
  }
}

export const getDimensions = ({ shapeWidth, shapeHeight, angle }) => {
  return {
    armrestPosition: null,
    connectors: [
      { type: 'left', x: 0, y: 0, rotation: 0 },
      { type: 'right', x: shapeWidth, y: shapeHeight, rotation: 90 },
    ],
  }
}

const CORNERDIAGR = ({
  id,
  width,
  height,
  x,
  y,
  draggable = false,
  verticalMetric = false,
  horizontalMetric = false,
  scale = 0,
  stageWidth,
  stageHeight,
  originalSofaForm = null,
  backrestWidth = 20,
  backrestLength = null, // long side of the 45 degree backrest rectangle (default: min(width, height) / sqrt2)
  rotation = 0,
  numberOfBigPillows = 0,
  sizeOfBigPillow = STANDART_PILLOW_SIZE, // Width of pillow in cm
  ...props
}) => {
  const shapeWidth = width
  const shapeHeight = height
  const shapeBackrestWidth = backrestWidth ?? BACK_REST_WIDTH
  const backPillowSize = sizeOfBigPillow ?? BACKREST_PILLOW_SIZE

  const groupWidth = shapeWidth
  const groupHeight = shapeHeight

  // Geometry is computed left-handed (backrest corner top-left); the right-handed twin mirrors x.
  const mx = (v: number) => shapeWidth - v
  const diag = diagGeometryL(shapeWidth, shapeHeight, shapeBackrestWidth, props.cornerPartLength, backrestLength)
  const strip = diag.strip
  const c = diag.c
  const pillows = strip
    ? diagPillowsL(strip, numberOfBigPillows, backPillowSize).map(p => ({
        x: mx(p.x),
        y: p.y,
        rotation: -p.rotation,
      }))
    : []

  // Backrest type icons: one section only (backrest_sections is ignored), centred on the strip and laid along it.
  const bt = props.backrestType
  const iconPlace =
    strip && (bt === 'MECHANIC' || bt === 'ELECTRIC' || bt === 'MECHANIC_AND_ELECTRIC')
      ? diagIconL(strip, bt === 'MECHANIC_AND_ELECTRIC')
      : null

  const dimensions = getDimensions({
    shapeWidth,
    shapeHeight,
    angle: rotation,
  })
  const connectors = dimensions.connectors

  // A function that limits exit of View zone
  const dragBound = e => {
    const pos = e
    if (pos) {
      if (pos.x < 0 + METRIC_SIZE * scale) pos.x = 0 + METRIC_SIZE * scale
      if (pos.x + groupWidth * scale > stageWidth) pos.x = stageWidth - groupWidth * scale
      if (pos.y < 0 + METRIC_SIZE * scale) pos.y = 0 + METRIC_SIZE * scale
      if (pos.y + groupHeight * scale > stageHeight) pos.y = stageHeight - groupHeight * scale
    }
    return pos
  }

  return (
    <Group
      id={id}
      draggable={draggable}
      name={'sofa_shape_group'}
      width={groupWidth}
      height={groupHeight}
      type="CORNERDIAGR"
      x={x}
      y={y}
      originalWidth={width}
      originalHeight={height}
      dragBoundFunc={e => dragBound(e)}
      originalSofaForm={originalSofaForm}
      armrestPosition={dimensions.armrestPosition}
      connectors={props.enabled_connectors == false ? [] : connectors}
      rotation={rotation}
    >
      {verticalMetric && <VerticalMetric x={0 - 50} y={0} height={groupHeight} width={null} />}
      {horizontalMetric && <HorizontalMetric x={0} y={0 - 50} height={null} width={groupWidth} />}
      <Rect // This rect is needed to properly get getClientRect dimensions.
        x={0}
        y={0}
        width={shapeWidth}
        height={shapeHeight}
      />
      <Shape
        offsetX={shapeWidth / 2}
        offsetY={shapeHeight / 2}
        x={shapeWidth / 2}
        y={shapeHeight / 2}
        fill={MAIN_SHAPE_COLOR}
        sceneFunc={(ctx, shape) => {
          // Outline: rectangle with an optional cut on the front corner (CORNERCUT semantics). The triangle behind
          // the backrest is part of it.
          ctx.beginPath()
          ctx.moveTo(mx(0), 0)
          ctx.lineTo(mx(shapeWidth), 0)
          ctx.lineTo(mx(shapeWidth), c)
          ctx.lineTo(mx(c), shapeHeight)
          ctx.lineTo(mx(0), shapeHeight)
          ctx.closePath()
          ctx.fillStrokeShape(shape)
          if (strip) {
            // the backrest: a rectangle rotated 45 degrees
            ctx.beginPath()
            ctx.moveTo(mx(strip.P1.x), strip.P1.y)
            ctx.lineTo(mx(strip.P2.x), strip.P2.y)
            ctx.lineTo(mx(strip.P3.x), strip.P3.y)
            ctx.lineTo(mx(strip.P4.x), strip.P4.y)
            ctx.closePath()
            ctx.strokeShape(shape)
          }
        }}
        stroke="black"
        strokeWidth={1}
        name={'sofa_shape'}
      />

      {strip && (
        <Shape
          // Shadow just inside the backrest, along its inner edge
          offsetX={shapeWidth / 2}
          offsetY={shapeHeight / 2}
          x={shapeWidth / 2}
          y={shapeHeight / 2}
          fill={MAIN_SHAPE_COLOR}
          sceneFunc={(ctx, shape) => {
            const line = diagShadowL(strip, SHADOW_WIDTH - 2, shapeWidth, shapeHeight, SHADOW_WIDTH / 2 + 1)
            if (!line) return
            ctx.beginPath()
            ctx.moveTo(mx(line[0].x), line[0].y)
            ctx.lineTo(mx(line[1].x), line[1].y)
            ctx.fillStrokeShape(shape)
          }}
          stroke={MAIN_SHAPE_SHADOW_COLOR}
          strokeWidth={SHADOW_WIDTH}
        />
      )}
      {pillows.map((pillow, index) => (
        <PillowComponent key={index} x={pillow.x} y={pillow.y} rotation={pillow.rotation} size={backPillowSize} tension={0.3} />
      ))}

      {iconPlace && (
        <Group x={mx(iconPlace.x)} y={iconPlace.y} rotation={-iconPlace.rotation}>
          {bt === 'MECHANIC' && <DoubleArrowComponent x={0} y={0} maxHeight={iconPlace.maxHeight} />}
          {bt === 'ELECTRIC' && <ArrowComponent x={0} y={0} maxHeight={iconPlace.maxHeight} />}
          {bt === 'MECHANIC_AND_ELECTRIC' && <MechanicAndElectricArrows x={0} y={0} maxHeight={iconPlace.maxHeight} />}
        </Group>
      )}

      {(props.enabled_connectors == false ? [] : connectors)?.map((conn, index) => (
        <Gizmo key={`gizmo-${index}`} settings={conn} shapeHeight={shapeHeight} shapeWidth={shapeWidth} />
      ))}
    </Group>
  )
}

export default CORNERDIAGR
