import { loadStage } from './stage-loader';
import { StageShowComponent } from '../components/stage/stage-show.component';
import { StageController } from '../services/stage-controller.service';

describe('loadStage', () => {
  it('gives the parts of a live reading from one shared request', async () => {
    const first = loadStage();
    expect(loadStage()).toBe(first);
    const kit = await first;
    expect(kit.StageShowComponent).toBe(StageShowComponent);
    expect(kit.StageController).toBe(StageController);
    expect(typeof kit.StageStartComponent).toBe('function');
    expect(typeof kit.loadStageMemory).toBe('function');
    expect(kit.STAGE_LEAVE_CONFIRM_MS).toBeGreaterThan(0);
    expect(kit.stageText(null, 'start')).toBe(kit.STAGE_TEXT_EN['start']);
  });
});
