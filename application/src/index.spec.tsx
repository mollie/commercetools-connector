import { createRoot } from 'react-dom/client';
import EntryPoint from './components/entry-point';

jest.mock('react-dom/client', () => ({
  createRoot: jest.fn(),
}));
jest.mock('./components/entry-point', () => () => null);

describe('index', () => {
  it('mounts the entry point into #app with createRoot', async () => {
    const render = jest.fn();
    (createRoot as jest.Mock).mockReturnValue({ render });
    const container = document.createElement('div');
    container.id = 'app';
    document.body.appendChild(container);

    await import('./index');

    expect(createRoot).toHaveBeenCalledWith(container);
    expect(render).toHaveBeenCalledTimes(1);
    expect(render.mock.calls[0][0].type).toBe(EntryPoint);
  });
});
