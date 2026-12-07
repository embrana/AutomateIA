import path from 'path';
import { Validator, type CapturedDeltaSpec } from '../../validation/validator.js';
import type { ValidationReport } from '../../validation/types.js';

export interface RuntimeValidationCheck {
  name: string;
  status: 'passed' | 'failed' | 'skipped';
  details?: string;
}

export interface RuntimeValidationExecution {
  report: ValidationReport;
  checks: RuntimeValidationCheck[];
}

export class ValidationRunner {
  private readonly capturedSpecs?: CapturedDeltaSpec[];

  constructor(private readonly validator = new Validator(), capturedSpecs?: readonly CapturedDeltaSpec[]) {
    this.capturedSpecs = capturedSpecs?.map(source => ({ ...source }));
  }

  async runChangeValidation(projectRoot: string, changeName: string): Promise<RuntimeValidationExecution> {
    const changeDir = path.join(projectRoot, 'openspec', 'changes', changeName);
    const report = this.capturedSpecs === undefined
      ? await this.validator.validateChangeDeltaSpecs(changeDir)
      : await this.validator.validateChangeDeltaSpecs(changeDir, this.capturedSpecs);
    return {
      report,
      checks: [
        {
          name: 'openspec_validate',
          status: report.valid ? 'passed' : 'failed',
          details: report.valid
            ? 'OpenSpec delta validation passed.'
            : `${report.summary.errors} error(s), ${report.summary.warnings} warning(s)`,
        },
      ],
    };
  }
}
