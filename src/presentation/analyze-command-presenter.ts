import type { ScanResult } from '../services/metadata-scanner-service.js';
import type { WaveResult } from '../waves/wave-builder.js';
import { createTranslator, type Translator } from '../i18n/messages.js';

export type AnalyzePresenterIO = {
  log: (message: string) => void;
};

export class AnalyzeCommandPresenter {
  public constructor(private readonly translate: Translator = createTranslator('en')) {}

  public reportAnalysisSummary(io: AnalyzePresenterIO, scanResult: ScanResult, waveResult: WaveResult): void {
    const components = scanResult.components.length;
    const dependencies = scanResult.dependencyResult.stats.totalDependencies;
    const cycles = scanResult.dependencyResult.circularDependencies.length;

    io.log(this.translate('found', { components, dependencies }));

    if (cycles > 0) {
      io.log(this.translate('cycles', { count: cycles }));
    }

    io.log('');
    io.log(this.translate('generatingWaves'));
    io.log(this.translate('waves', { count: waveResult.waves.length }));
    io.log(this.translate('total', { count: waveResult.totalComponents }));
    if (waveResult.unplacedComponents.length > 0) {
      io.log(this.translate('unplaced', { count: waveResult.unplacedComponents.length }));
    }
  }

  public reportPlanSaved(io: AnalyzePresenterIO, planPath: string): void {
    io.log(this.translate('planSaved', { path: planPath }));
    io.log('');
    io.log(this.translate('next'));
    io.log(this.translate('review'));
    io.log(this.translate('commit'));
    io.log(this.translate('usePlan', { path: planPath }));
  }

  public reportReportSaved(io: AnalyzePresenterIO, outputPath: string, format: 'json' | 'html'): void {
    io.log(this.translate('reportSaved', { path: outputPath, format }));
  }
}
