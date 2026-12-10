import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import { App } from '../../App';
import { DEFAULT_DB_NAME } from '../../services/storage';
import * as imageCompression from '../../utils/imageCompression';
import * as cloudSyncService from '../../services/cloudSyncService';

function deleteDatabase(): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(DEFAULT_DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

describe('Obramax Inventário App integration', () => {
  beforeEach(async () => {
    localStorage.clear();
    await deleteDatabase();
    URL.createObjectURL = vi.fn(() => 'blob:mock-preview-url');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(imageCompression, 'compressImage').mockResolvedValue(
      new Blob(['compressed-jpeg'], { type: 'image/jpeg' }),
    );
    vi.spyOn(cloudSyncService, 'isCloudConfigured').mockReturnValue(false);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders logos and operator selection, and allows switching operators', async () => {
    render(<App />);

    expect(screen.getByAltText(/HMY/i)).toBeInTheDocument();
    expect(screen.getByAltText(/Obramax/i)).toBeInTheDocument();

    expect(await screen.findByText('Carlos')).toBeInTheDocument();
    expect(screen.getByText('CAR')).toBeInTheDocument();
    expect(screen.getByText('Gabriel')).toBeInTheDocument();
    expect(screen.getByText('GAB')).toBeInTheDocument();
    expect(screen.getByText('Kaio')).toBeInTheDocument();
    expect(screen.getByText('KAI')).toBeInTheDocument();
    expect(screen.getByText('Sidiney')).toBeInTheDocument();
    expect(screen.getByText('SID')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Carlos/i }));

    expect(await screen.findByText(/Operador:/i)).toBeInTheDocument();
    expect(screen.getByText('Carlos')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Trocar/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Registrar$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Registros/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Dados & Relatório/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Trocar/i }));
    expect(await screen.findByText(/Selecione o Operador/i)).toBeInTheDocument();
  });

  it('defaults to light theme and toggles between light and dark mode', async () => {
    localStorage.clear();
    document.documentElement.classList.remove('dark');
    render(<App />);

    const toggleBtn = await screen.findByRole('button', { name: /Alternar tema/i });
    const hmyLogo = screen.getByAltText(/HMY/i) as HTMLImageElement;
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(hmyLogo.src).toContain('hmy-logo.png');

    fireEvent.click(toggleBtn);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem('obramax-theme')).toBe('dark');
    expect(hmyLogo.src).toContain('hmy-logo-white.png');

    fireEvent.click(toggleBtn);
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(localStorage.getItem('obramax-theme')).toBe('light');
    expect(hmyLogo.src).toContain('hmy-logo.png');
  });

  it('completes inventory registration, displays record, and supports revision with history', async () => {
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: /Carlos/i }));

    // Step 1: Select Familia = Exp. Gerais
    const familySelect = await screen.findByLabelText(/^Família$/i);
    fireEvent.change(familySelect, { target: { value: 'Exp. Gerais' } });

    // Step 3: Select Cinza (0017)
    fireEvent.click(screen.getByRole('button', { name: /Cinza \(0017\)/i }));

    // Step 4: PROCV shows matching items; filter Exp. Gerais by typing substring
    const productFilterInput = await screen.findByLabelText(/Filtrar produto/i);
    fireEvent.change(productFilterInput, { target: { value: 'Fundo Liso Decorativo 1100' } });

    await waitFor(() => {
      expect(screen.getByText(/008004--0039/i)).toBeInTheDocument();
      expect(screen.queryByText(/008004--0112/i)).not.toBeInTheDocument();
    });

    // Narrow down to the exact dimension so only 1 item remains
    fireEvent.change(productFilterInput, { target: { value: 'Fundo Liso Decorativo 1100x300' } });

    // Step 5: Quantity and photo
    const quantityInput = screen.getByLabelText(/Quantidade/i);
    fireEvent.change(quantityInput, { target: { value: '12' } });

    const photoInput = screen.getByLabelText(/Foto do Palete/i);
    const mockFile = new File(['photo-bytes'], 'palete.jpg', { type: 'image/jpeg' });
    fireEvent.change(photoInput, { target: { files: [mockFile] } });

    await waitFor(() => {
      expect(imageCompression.compressImage).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByRole('button', { name: /Registrar Palete/i }));

    expect(
      await screen.findByText(/Palete CAR-001 registrado!/i, {}, { timeout: 5000 }),
    ).toBeInTheDocument();

    // Test "Sim, cadastrar outro igual" keeps family/color/item and registers CAR-002
    fireEvent.click(screen.getByRole('button', { name: /Sim, cadastrar outro igual/i }));
    expect((screen.getByLabelText(/^Família$/i) as HTMLSelectElement).value).toBe('Exp. Gerais');

    fireEvent.change(screen.getByLabelText(/Quantidade/i), { target: { value: '8' } });
    fireEvent.change(screen.getByLabelText(/Foto do Palete/i), {
      target: { files: [new File(['photo-2'], 'palete2.jpg', { type: 'image/jpeg' })] },
    });
    await waitFor(() => {
      expect(imageCompression.compressImage).toHaveBeenCalledTimes(2);
    });
    fireEvent.click(screen.getByRole('button', { name: /Registrar Palete/i }));
    expect(
      await screen.findByText(/Palete CAR-002 registrado!/i, {}, { timeout: 5000 }),
    ).toBeInTheDocument();

    // Switch to Registros tab
    fireEvent.click(screen.getByRole('button', { name: /Registros/i }));

    expect(await screen.findByText('CAR-001')).toBeInTheDocument();
    expect(screen.getByText('CAR-002')).toBeInTheDocument();

    // Test double-check delete on CAR-002
    const deleteButtons = screen.getAllByRole('button', { name: /^Excluir$/i });
    fireEvent.click(deleteButtons[0]);
    expect(await screen.findByText(/Excluir palete CAR-002\?/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Sim, continuar/i }));
    expect(await screen.findByText(/Confirmação final — CAR-002/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Confirmar Exclusão/i }));

    await waitFor(() => {
      expect(screen.queryByText('CAR-002')).not.toBeInTheDocument();
    });

    // Revise CAR-001
    fireEvent.click(screen.getByRole('button', { name: /Revisar \/ Editar/i }));
    const editQtyInput = await screen.findByLabelText(/Nova Quantidade/i);
    fireEvent.change(editQtyInput, { target: { value: '15' } });
    fireEvent.click(screen.getByRole('button', { name: /Salvar Revisão/i }));

    expect(await screen.findByText(/Revisado \(1x\)/i)).toBeInTheDocument();

    // Open revision history
    fireEvent.click(screen.getByRole('button', { name: /Revisado \(1x\)/i }));
    expect(await screen.findByText(/Histórico de Revisões/i)).toBeInTheDocument();
    const historyDialog = screen.getByRole('dialog');
    expect(historyDialog).toHaveTextContent(/Quantidade:\s*12\s*→\s*15/);
  }, 45000);

  it('orders specification fields and resets selection via Limpar selecionados', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /Carlos/i }));

    const searchInput = await screen.findByLabelText(/Buscar família/i);
    fireEvent.change(searchInput, { target: { value: 'ref' } });
    const listbox = await screen.findByRole('listbox', { name: /Sugestões de família/i });
    const suggestion = within(listbox).getByRole('option', { name: /Reforço Palete/i });
    fireEvent.click(suggestion);
    expect((screen.getByLabelText(/^Família$/i) as HTMLSelectElement).value).toBe('Reforço Palete');

    const specLabels = Array.from(document.querySelectorAll('label[for^="attr-"]')).map(
      (el) => el.textContent,
    );
    expect(specLabels).toEqual(['Tipo', 'Posição', 'Largura', 'Profundidade', 'Altura']);

    fireEvent.click(screen.getByRole('button', { name: /Limpar selecionados/i }));
    expect((screen.getByLabelText(/^Família$/i) as HTMLSelectElement).value).toBe('');
  });

  it('registers mounted Cesto Chapa as 3 exploded records (Base + Lateral Esquerda + Lateral Direita)', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /Carlos/i }));

    fireEvent.change(await screen.findByLabelText(/^Família$/i), {
      target: { value: 'Cesto Chapa' },
    });
    fireEvent.click(await screen.findByRole('button', { name: /Montado \(3 peças\)/i }));

    fireEvent.change(screen.getByLabelText(/^Tipo$/i), { target: { value: 'Palete' } });
    fireEvent.change(screen.getByLabelText(/^Largura$/i), { target: { value: '1150' } });
    fireEvent.change(screen.getByLabelText(/^Profundidade$/i), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText(/^Altura$/i), { target: { value: '500' } });
    fireEvent.click(screen.getByRole('button', { name: /Cinza \(0017\)/i }));

    await waitFor(() => {
      expect(screen.getByText('008329--1600')).toBeInTheDocument();
      expect(screen.getByText('008329--1597')).toBeInTheDocument();
      expect(screen.getByText('008329--1598')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Quantidade/i), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText(/Foto do Palete/i), {
      target: { files: [new File(['cesto'], 'cesto.jpg', { type: 'image/jpeg' })] },
    });
    await waitFor(() => {
      expect(imageCompression.compressImage).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByRole('button', { name: /Registrar Palete/i }));
    expect(
      await screen.findByText(/Paletes CAR-001, CAR-002, CAR-003 registrados \(Cesto Montado\)/i),
    ).toBeInTheDocument();
  });

  it('renders Data & Report tab actions', async () => {
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: /Gabriel/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Dados & Relatório/i }));

    expect(await screen.findByRole('button', { name: /Baixar Relatório Excel/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Baixar Pacote Completo/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Exportar \/ Compartilhar Pacote/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/Importar e Unificar/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Atualizar Planilha de Produtos/i)).toBeInTheDocument();
  });

  it('shows only floating available colors for selected product (Galvanizado 0153 and Sem Pintura 0)', async () => {
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: /Carlos/i }));

    const familySelect = await screen.findByLabelText(/^Família$/i);
    fireEvent.change(familySelect, { target: { value: 'Plano Metalico' } });

    fireEvent.change(screen.getByLabelText(/Tipo/i), { target: { value: 'NA' } });
    fireEvent.change(screen.getByLabelText(/Posição/i), { target: { value: 'NA' } });
    fireEvent.change(screen.getByLabelText(/Largura/i), { target: { value: '125' } });
    fireEvent.change(screen.getByLabelText(/Profundidade/i), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText(/Altura/i), { target: { value: '22' } });

    expect(
      await screen.findByRole('button', { name: /Galvanizado \(0153\)/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Laranja \(0009\)/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Cinza \(0017\)/i })).not.toBeInTheDocument();
    expect(await screen.findByText(/008329--0172/i)).toBeInTheDocument();

    fireEvent.change(familySelect, { target: { value: 'Etiq. Carga' } });

    expect(
      await screen.findByRole('button', { name: /Sem Pintura \(0\)/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Laranja \(0009\)/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Cinza \(0017\)/i })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Galvanizado \(0153\)/i }),
    ).not.toBeInTheDocument();
  });
});
