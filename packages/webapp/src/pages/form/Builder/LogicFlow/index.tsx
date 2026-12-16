import { ReactFlowProvider } from 'react-flow-renderer'

import IconEdgeArrow from '@/assets/edge-arrow.svg?react'

import { Flow } from './Flow'

export default function LogicFlow() {
  return (
    // React Flow positions nodes and edges from the left edge of the canvas.
    <div className="logic-flow" dir="ltr">
      <IconEdgeArrow className="absolute opacity-0" />
      <ReactFlowProvider>
        <Flow />
      </ReactFlowProvider>
    </div>
  )
}
