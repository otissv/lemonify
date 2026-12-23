import {
  documentsContract,
  drawingContract,
} from '@/features/documents/documents-contract'
import { jobsContract } from '@/features/jobs/jobs-contract'
import { keybindingsContract } from '@/features/keybindings/keybindings-contract'
import { imagesContract } from '@/features/sources/images-contract'
import {
  runsContract,
  workflowsContract,
} from '@/features/workflows/workflows-contract'

/** Every endpoint of the API: its address, what it takes and what it answers. The server implements it and the client is typed by it. */
export const apiContract = {
  documents: documentsContract,
  drawing: drawingContract,
  images: imagesContract,
  jobs: jobsContract,
  keybindings: keybindingsContract,
  runs: runsContract,
  workflows: workflowsContract,
}
