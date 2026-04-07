/**
 * Express server for the Persona Feedback Simulator.
 * - Serves the static frontend from /public
 * - Exposes a minimal health endpoint for sanity checks
 * - Provides an OpenAI-powered simulation endpoint
 */

import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import OpenAI from 'openai';

try {
  dotenv.config();

  const app = express();

  // Enable CORS for API calls from other origins (useful during development).
  app.use(cors());

  // Parse JSON request bodies for API endpoints.
  app.use(express.json({ limit: '1mb' }));

  // Serve static frontend assets.
  app.use(express.static('public'));

  // OpenAI client (used by /api/simulate).
  const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY
  });

  // Simple health check endpoint.
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  app.post('/api/simulate', async (req, res) => {
    try {
      const { productIdea, personas } = req.body ?? {};

      if (typeof productIdea !== 'string' || productIdea.trim().length === 0) {
        return res.status(400).json({
          error: 'Invalid input',
          details: 'productIdea must be a non-empty string.'
        });
      }

      if (!Array.isArray(personas) || personas.length !== 5) {
        return res.status(400).json({
          error: 'Invalid input',
          details: 'personas must be an array of exactly 5 persona objects.'
        });
      }

      const normalizedPersonas = personas.map((p, idx) => {
        const name = typeof p?.name === 'string' ? p.name.trim() : '';
        const role = typeof p?.role === 'string' ? p.role.trim() : '';
        const concern = typeof p?.concern === 'string' ? p.concern.trim() : '';

        return {
          index: idx + 1,
          name,
          role,
          concern
        };
      });

      const incomplete = normalizedPersonas.some(
        (p) => !p.name || !p.role || !p.concern
      );
      if (incomplete) {
        return res.status(400).json({
          error: 'Invalid input',
          details:
            'Each persona must include non-empty name, role, and concern fields.'
        });
      }

      if (!process.env.OPENAI_API_KEY || process.env.OPENAI_API_KEY.trim() === '') {
        return res.status(500).json({
          error: 'Server configuration error',
          details:
            'OPENAI_API_KEY is missing. Add it to .env and restart the server.'
        });
      }

      const personasBlock = normalizedPersonas
        .map(
          (p) =>
            `Persona ${p.index}\n- Name: ${p.name}\n- Role/Background: ${p.role}\n- Key Concern: ${p.concern}`
        )
        .join('\n\n');

      const systemMessage = [
        'You are simulating a realistic, nuanced debate among five different personas about a product idea.',
        'Your job is to help stress-test the idea with candid, conversational feedback.',
        '',
        'Output MUST be valid JSON only (no markdown, no extra text) with this exact shape:',
        '{ "debate": [ { "speaker": string, "message": string } ], "synthesis": string }',
        '',
        'Rules:',
        '- Each persona should speak 2-3 times (so 10-15 debate turns total).',
        '- Show genuine disagreement and different perspectives.',
        '- Keep responses realistic, concrete, and conversational (avoid generic marketing language).',
        '- End with a brief synthesis capturing key tensions, insights, and open questions.'
      ].join('\n');

      const userMessage = [
        'Product idea:',
        productIdea.trim(),
        '',
        'Personas:',
        personasBlock,
        '',
        'Generate the debate and synthesis now.'
      ].join('\n');

      let response;
      try {
        response = await openai.responses.create({
          model: 'gpt-4.1-mini',
          input: [
            { role: 'system', content: systemMessage },
            { role: 'user', content: userMessage }
          ],
          text: { format: { type: 'json_object' } }
        });
      } catch (openaiErr) {
        console.error('OpenAI call failed', {
          endpoint: '/api/simulate',
          model: 'gpt-4.1-mini',
          errorMessage: openaiErr?.message,
          productIdeaLength: productIdea?.length,
          personasCount: personas?.length
        });

        return res.status(500).json({
          error: 'Failed to generate simulation',
          details:
            'OpenAI request failed. Check your API key, model access, and server logs for details.'
        });
      }

      const content = response?.output_text;
      if (typeof content !== 'string' || content.trim().length === 0) {
        console.error('OpenAI returned empty content', {
          endpoint: '/api/simulate',
          responseKeys: response ? Object.keys(response) : null
        });
        return res.status(500).json({
          error: 'Failed to generate simulation',
          details: 'OpenAI returned an empty response.'
        });
      }

      let parsed;
      try {
        parsed = JSON.parse(content);
      } catch (parseErr) {
        console.error('Failed to parse OpenAI JSON', {
          endpoint: '/api/simulate',
          errorMessage: parseErr?.message,
          rawPreview: content.slice(0, 500)
        });
        return res.status(500).json({
          error: 'Failed to generate simulation',
          details: 'OpenAI returned malformed JSON.'
        });
      }

      const debate = parsed?.debate;
      const synthesis = parsed?.synthesis;

      if (!Array.isArray(debate) || typeof synthesis !== 'string') {
        console.error('OpenAI JSON missing required fields', {
          endpoint: '/api/simulate',
          parsedKeys: parsed ? Object.keys(parsed) : null
        });
        return res.status(500).json({
          error: 'Failed to generate simulation',
          details:
            "OpenAI response JSON didn't match the expected schema (debate array + synthesis string)."
        });
      }

      return res.json({ debate, synthesis });
    } catch (err) {
      console.error('Unhandled /api/simulate error', {
        errorMessage: err?.message,
        stack: err?.stack
      });
      return res.status(500).json({
        error: 'Server error',
        details: 'An unexpected error occurred while running the simulation.'
      });
    }
  });

  const PORT = 3000;
  app.listen(PORT, () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
} catch (err) {
  console.error('Failed to start server:', err);
  process.exit(1);
}
