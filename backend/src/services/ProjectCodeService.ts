import { IsNull, Not } from 'typeorm';
import { AppDataSource } from '../config/database';
import { Company } from '../entities/Company';
import { Project } from '../entities/Project';

/**
 * Company project code: PREFIX-YY-NNN (e.g. ABS-26-300).
 *
 * - PREFIX: first 3 letters of the company name. When another company already
 *   uses them, the 3rd letter is replaced by the next letters of the name
 *   (Abk = ABK, so Abk Stone = ABS). Saved on the company, so it never changes.
 * - YY: year of the project's registration date (or of today when missing).
 * - NNN: one progressive shared by all companies and years, starting from 300.
 *
 * The internal project_number stays as it is.
 */
export const PROJECT_CODE_START = 300;

const lettersOf = (name: string) =>
  (name || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '');

/** Candidate prefixes for a company name, best first. */
export function prefixCandidates(name: string): string[] {
  const l = lettersOf(name).padEnd(3, 'X');
  const out: string[] = [];
  const add = (p: string) => { if (!out.includes(p)) out.push(p); };
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (let i = 2; i < l.length; i++) add(l.slice(0, 2) + l[i]);
  for (const c of alphabet) add(l.slice(0, 2) + c);
  for (const b of alphabet) for (const c of alphabet) add(l[0] + b + c);
  return out;
}

export function pickPrefix(name: string, used: Set<string>): string {
  return prefixCandidates(name).find(p => !used.has(p)) || lettersOf(name).slice(0, 3);
}

const yearOf = (registrationDate?: Date | string | null) => {
  const d = registrationDate ? new Date(registrationDate) : new Date();
  const y = isNaN(d.getTime()) ? new Date().getFullYear() : d.getFullYear();
  return String(y % 100).padStart(2, '0');
};

export class ProjectCodeService {
  private companies = () => AppDataSource.getRepository(Company);
  private projects = () => AppDataSource.getRepository(Project);

  /** The company's prefix, assigned (and saved) the first time it is needed. */
  async getPrefix(companyId: string): Promise<string | null> {
    const company = await this.companies().findOne({ where: { id: companyId } });
    if (!company) return null;
    if (company.project_code_prefix) return company.project_code_prefix;
    const others = await this.companies().find({ where: { project_code_prefix: Not(IsNull()) } });
    const used = new Set(others.map(c => c.project_code_prefix as string));
    company.project_code_prefix = pickPrefix(company.name, used);
    await this.companies().save(company);
    return company.project_code_prefix;
  }

  /** Gives a prefix to every company that has none, oldest company first. */
  async assignMissingPrefixes(): Promise<number> {
    const all = await this.companies().find({ order: { created_at: 'ASC' } });
    const used = new Set(all.filter(c => c.project_code_prefix).map(c => c.project_code_prefix as string));
    let count = 0;
    for (const c of all) {
      if (c.project_code_prefix) continue;
      c.project_code_prefix = pickPrefix(c.name, used);
      used.add(c.project_code_prefix);
      await this.companies().update(c.id, { project_code_prefix: c.project_code_prefix });
      count++;
    }
    return count;
  }

  /** Next free code, e.g. ABS-26-300: the number is shared by all companies. */
  async nextCode(companyId: string, registrationDate?: Date | string | null): Promise<string | null> {
    const prefix = await this.getPrefix(companyId);
    if (!prefix) return null;
    const [row] = await AppDataSource.query(
      `SELECT MAX(substring(project_code from '^[A-Z]{3}-[0-9]{2}-([0-9]+)$')::int) AS max FROM projects`,
    );
    const max = Math.max(PROJECT_CODE_START - 1, Number(row?.max) || 0);
    return `${prefix}-${yearOf(registrationDate)}-${max + 1}`;
  }

  /**
   * One time: the first version numbered each company and year from 300.
   * Gives every automatic code a new number from the shared progressive.
   */
  async renumberSharedOnce(): Promise<number> {
    await AppDataSource.query(`CREATE TABLE IF NOT EXISTS app_migrations (name varchar PRIMARY KEY, ran_at timestamptz DEFAULT now())`);
    const name = 'project_codes_shared_progressive';
    const done = await AppDataSource.query(`SELECT 1 FROM app_migrations WHERE name = $1`, [name]);
    if (done.length) return 0;
    const cleared = await AppDataSource.query(
      `UPDATE projects SET project_code = NULL WHERE project_code ~ '^[A-Z]{3}-[0-9]{2}-[0-9]+$' RETURNING id`,
    );
    await this.backfill();
    await AppDataSource.query(`INSERT INTO app_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING`, [name]);
    return Array.isArray(cleared[0]) ? cleared[0].length : cleared.length;
  }

  /** Gives a code to the project if it has a supplier and no code yet. Retries on a clash. */
  async ensureCode(projectId: string): Promise<void> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const p = await this.projects().findOne({ where: { id: projectId } });
      if (!p || p.project_code || !p.supplier_id) return;
      const code = await this.nextCode(p.supplier_id, p.registration_date);
      if (!code) return;
      try {
        await this.projects().update({ id: projectId, project_code: IsNull() }, { project_code: code });
        return;
      } catch (e: any) {
        if (e?.code !== '23505' && e?.driverError?.code !== '23505') throw e; // retry only on a code clash
      }
    }
  }

  /** Codes for projects saved before this feature, in internal-number order. */
  async backfill(): Promise<number> {
    const missing = await this.projects().find({
      where: { project_code: IsNull(), supplier_id: Not(IsNull()) },
      order: { project_number: 'ASC' },
    });
    for (const p of missing) await this.ensureCode(p.id);
    return missing.length;
  }

  /** Checks a manually edited code; returns the cleaned code or throws. */
  async validateManualCode(projectId: string, raw: unknown): Promise<string> {
    const code = String(raw ?? '').trim().toUpperCase();
    if (!code) throw new Error('Il codice progetto non può essere vuoto');
    if (code.length > 50) throw new Error('Il codice progetto è troppo lungo');
    const clash = await this.projects().findOne({ where: { project_code: code } });
    if (clash && clash.id !== projectId) throw new Error(`Il codice ${code} è già usato da un altro progetto`);
    return code;
  }
}
