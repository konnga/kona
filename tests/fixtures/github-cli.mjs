#!/usr/bin/env node
// Explicit protocol fixture, NOT the GitHub CLI and never evidence of a live account.
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs'
const config = process.argv[1] + '.json', args = process.argv.slice(2), state = JSON.parse(readFileSync(config, 'utf8')), endpoint = args.at(-1), method = args[args.indexOf('--method') + 1]
let input = ''; for await (const bytes of process.stdin) input += bytes
const body = input ? JSON.parse(input) : undefined
appendFileSync(config + '.log', JSON.stringify({ endpoint, method, body, args }) + '\n')
const save = () => writeFileSync(config, JSON.stringify(state))
const output = value => { process.stdout.write(JSON.stringify(value)); process.exit(0) }
const fail = () => { process.stderr.write('SYNTHETIC_GITHUB_SECRET authorization error'); process.exit(1) }
if (args[0] !== 'api' || args[args.indexOf('--hostname') + 1] !== 'github.com') fail()
if (state.hang && endpoint.includes(state.hang)) { await new Promise(resolve => setTimeout(resolve, 25000)); process.exit(1) }
if (state.fail && endpoint.includes(state.fail)) fail()
if (endpoint === 'user') output(state.actor)
const [path, query = ''] = endpoint.split('?'), match = /^repos\/([^/]+\/[^/]+)(.*)$/.exec(path); if (!match) fail()
const name = match[1], suffix = match[2], repo = state.repos[name]; if (!repo) fail()
if (!suffix) output(repo)
if (suffix.startsWith('/branches/')) { const name = decodeURIComponent(suffix.slice(10)), sha = repo.branches[name]; if (!sha) fail(); output({ name, commit: { sha } }) }
if (suffix.startsWith('/compare/')) { const base = decodeURIComponent(suffix.slice(9).split('...')[0]); output({ base_commit: { sha: base }, ahead_by: state.ahead ?? 1, status: state.ahead === 0 ? 'identical' : 'ahead' }) }
if (suffix === '/pulls' && method === 'GET') {
  const params = new URLSearchParams(query); output(state.pulls.filter(pr => pr.base.repo.full_name === name && pr.state === 'open' && `${pr.head.repo.full_name.split('/')[0]}:${pr.head.ref}` === params.get('head') && pr.base.ref === params.get('base')))
}
if (/^\/pulls\/\d+$/.test(suffix)) { const pr = state.pulls.find(pr => pr.base.repo.full_name === name && pr.number === Number(suffix.split('/')[2])); if (!pr) fail(); output(pr) }
if (suffix === '/pulls' && method === 'POST') {
  if (state.rejectPost) fail()
  const [owner, headBranch] = body.head.split(':'), headRepo = `${owner}/${body.head_repo}`, head = state.repos[headRepo]; if (!head) fail()
  const number = state.pulls.length + 1, pr = { number, html_url: `https://github.com/${name}/pull/${number}`, title: body.title, body: body.body, state: 'open', draft: body.draft, base: { ref: body.base, sha: repo.branches[body.base], repo: { id: repo.id, full_name: name } }, head: { ref: headBranch, sha: state.moveAfterPost || head.branches[headBranch], repo: { id: head.id, full_name: headRepo } } }
  state.pulls.push(pr); save(); if (state.dropResponse) fail(); output(pr)
}
fail()
