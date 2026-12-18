/**
 * API Route para geração de PDF usando Puppeteer
 * Endpoint: POST /api/pdf/generate
 *
 * Recebe HTML ou URL e retorna PDF com fidelidade visual total
 * Compatível com Vercel (usa @sparticuz/chromium) e desenvolvimento local
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { existsSync } from 'fs';
import { createClient } from '@supabase/supabase-js';
import { aplicarSessaoNaPagina } from './_lib/sessaoPdf.js';
import { criarSessaoTecnica, resolverTokenDaPagina } from './_lib/sessaoTecnica.js';

interface GeneratePDFRequest {
  html?: string;
  url?: string;
  /** Token de quem pede (Fase 7, P3): prova que está logado; a página lê com o usuário técnico */
  accessToken?: string;
  filename?: string;
  options?: {
    format?: 'A4' | 'Letter' | 'Legal';
    orientation?: 'landscape' | 'portrait';
    printBackground?: boolean;
    margin?: {
      top?: string;
      bottom?: string;
      left?: string;
      right?: string;
    };
  };
}

// Caminhos comuns do Chrome/Edge por sistema operacional (para dev local)
const BROWSER_PATHS = {
  win32: [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ],
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ],
  linux: ['/usr/bin/google-chrome', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'],
};

function findLocalBrowser(): string | null {
  const platform = process.platform as keyof typeof BROWSER_PATHS;
  const paths = BROWSER_PATHS[platform] || [];

  console.log(`🔍 Procurando navegador no ${platform}...`);

  for (const path of paths) {
    try {
      if (path && existsSync(path)) {
        console.log('✅ Navegador encontrado:', path);
        return path;
      }
    } catch (e) {
      // Silenciar erros
    }
  }

  return null;
}

// Fase 7 (P3): usuário técnico do PDF. Criado uma vez por instância: a sessão fica em
// memória enquanto a função estiver quente (ver _lib/sessaoTecnica)
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
const CHAVE_SERVICO = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const SEM_SESSAO = { auth: { autoRefreshToken: false, persistSession: false } };
const supabaseAdmin =
  SUPABASE_URL && CHAVE_SERVICO ? createClient(SUPABASE_URL, CHAVE_SERVICO, SEM_SESSAO) : null;
const obterSessaoTecnica = supabaseAdmin
  ? criarSessaoTecnica({
      supabaseAdmin: supabaseAdmin as any,
      criarClienteAuth: () => createClient(SUPABASE_URL, CHAVE_SERVICO, SEM_SESSAO) as any,
      email: process.env.PDF_USUARIO_EMAIL || '',
    })
  : async () => undefined;

export default async function handler(
  req: IncomingMessage & { body: GeneratePDFRequest; method?: string },
  res: ServerResponse
) {
  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }

  let browser;

  try {
    const body: GeneratePDFRequest = req.body;

    if (!body.html && !body.url) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'HTML ou URL é obrigatório' }));
      return;
    }

    // Sem chave de serviço (ex.: dev local) a página abre sem login, como antes
    let tokenDaPagina: string | undefined;
    if (body.url && supabaseAdmin) {
      const sessao = await resolverTokenDaPagina({
        tokenDeQuemPede: body.accessToken,
        validarToken: async (token) => {
          const { data, error } = await supabaseAdmin.auth.getUser(token);
          return !error && !!data?.user;
        },
        obterSessaoTecnica,
      });
      if (sessao.ok === false) {
        res.statusCode = sessao.status;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: sessao.erro }));
        return;
      }
      tokenDaPagina = sessao.token;
    }

    console.log('🚀 Iniciando geração de PDF...');
    console.log('📦 Tamanho do HTML:', body.html?.length || 0, 'caracteres');

    const puppeteerModule = await import('puppeteer-core');
    const puppeteer = puppeteerModule.default || puppeteerModule;

    // Tentar browser local primeiro (dev), senão usar @sparticuz/chromium (produção/Vercel)
    const localBrowser = findLocalBrowser();
    console.log('🔍 Browser local encontrado:', localBrowser || '(nenhum)');

    if (localBrowser) {
      console.log('🔧 Usando browser local:', localBrowser);
      browser = await puppeteer.launch({
        executablePath: localBrowser,
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
        ],
      });
    } else {
      console.log('🔧 Usando @sparticuz/chromium (Vercel)...');
      const { default: chromium } = await import('@sparticuz/chromium');
      const executablePath = await chromium.executablePath();
      console.log('📍 Chromium path:', executablePath);
      browser = await puppeteer.launch({
        args: [
          ...chromium.args,
          '--disable-dev-shm-usage',
          '--disable-gpu',
          '--single-process',
          '--no-zygote',
          '--disable-extensions',
          '--disable-background-networking',
          '--disable-default-apps',
          '--disable-sync',
          '--disable-translate',
          '--metrics-recording-only',
          '--no-first-run',
        ],
        executablePath: executablePath,
        headless: true,
      });
    }

    console.log('✅ Browser iniciado');

    const page = await browser.newPage();

    await page.setViewport({
      width: 2200,
      height: 1328,
      deviceScaleFactor: 1,
    });
    console.log('✅ Viewport configurado: 2200x1328');

    await page.emulateMediaType('screen');

    if (body.html) {
      await page.setContent(body.html, {
        waitUntil: 'networkidle0',
        timeout: 45000,
      });
    } else if (body.url) {
      const cabecalhoHost = req.headers['x-forwarded-host'] || req.headers.host;
      await aplicarSessaoNaPagina(page, {
        urlPagina: body.url,
        hostRequisicao: Array.isArray(cabecalhoHost) ? cabecalhoHost[0] : cabecalhoHost,
        supabaseUrl: SUPABASE_URL,
        accessToken: tokenDaPagina,
      });
      await page.goto(body.url, {
        waitUntil: 'networkidle0',
        timeout: 45000,
      });
    }

    await page.evaluateHandle('document.fonts.ready');

    await page.evaluate(() => {
      window.dispatchEvent(new Event('resize'));
    });

    // Aguardar indicador de prontidão (se existir) ou timeout curto
    try {
      await page.waitForFunction(
        () => {
          const container = document.getElementById('pdf-ready');
          return container && container.getAttribute('data-ready') === 'true';
        },
        { timeout: 5000, polling: 300 }
      );
      console.log('✅ Indicador de prontidão confirmado!');
    } catch (error) {
      console.log('⚠️ Indicador não encontrado, continuando...');
    }

    // Pequena pausa para renderização final
    await new Promise((resolve) => setTimeout(resolve, 500));

    console.log('📸 Gerando PDF...');

    const pdfOptions = {
      width: '2200px',
      height: '1328px',
      printBackground: true,
      margin: {
        top: '0mm',
        bottom: '0mm',
        left: '0mm',
        right: '0mm',
      },
      preferCSSPageSize: false,
    };

    const pdf = await page.pdf(pdfOptions);

    console.log('✅ PDF gerado com sucesso!');

    const filename = body.filename || `documento_${Date.now()}.pdf`;
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', pdf.length.toString());

    res.end(pdf);
  } catch (error) {
    console.error('❌ Erro ao gerar PDF:', error);
    console.error('📋 Stack trace:', error instanceof Error ? error.stack : 'N/A');

    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        error: 'Erro ao gerar PDF',
        message: error instanceof Error ? error.message : 'Erro desconhecido',
      })
    );
  } finally {
    if (browser) {
      await browser.close();
      console.log('🔒 Browser fechado');
    }
  }
}
