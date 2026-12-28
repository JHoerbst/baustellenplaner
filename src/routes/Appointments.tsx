import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../lib/app';
import { today, relativeDay, longDay, dayOf, formatTime, clockOf, addDays, appointmentTime, daySpan, isMultiDay, lastDayOf } from '../lib/format';
import type { Appointment } from '../lib/types';
import { EntityForm, type Field } from '../ui/EntityForm';
import { Empty, PageTitle } from '../ui/Layout';

/** The form asks for days and times separately; the last day and the times may stay empty. */
function toForm(t: Partial<Appointment>): Record<string, unknown> {
  const timed = !!t.start && !t.allDay;
  const date = t.start ? dayOf(t.start) : '';
  const lastDate = t.endTime ? dayOf(t.endTime) : '';
  return {
    ...t,
    date,
    lastDate: lastDate > date ? lastDate : '',
    from: timed ? clockOf(t.start!) : '',
    to: timed && t.endTime ? clockOf(t.endTime) : '',
  };
}

function fromForm({ date, lastDate, from, to, ...rest }: Record<string, unknown>): Record<string, unknown> {
  const at = (day: string, clock: string) => new Date(`${day}T${clock}`);
  const first = String(date);
  const last = lastDate ? String(lastDate) : first;
  if (last < first) throw new Error('Das Ende liegt vor dem Beginn.');
  if (!from) {
    return { ...rest, start: at(first, '00:00').toISOString(), endTime: last > first ? at(last, '00:00').toISOString() : null, allDay: true };
  }
  if (last > first && !to) throw new Error('Gib auch an, bis wann der Termin am letzten Tag dauert.');
  const start = at(first, String(from));
  let endTime: string | null = null;
  if (to) {
    let end = at(last, String(to));
    // On a single day, an end before the start means past midnight.
    if (end <= start) end = at(addDays(last, 1), String(to));
    endTime = end.toISOString();
  }
  return { ...rest, start: start.toISOString(), endTime, allDay: false };
}

/** Select value that stands for "create a new company". */
const NEW_COMPANY = '__new';

export default function Appointments() {
  const { appointments, trades, companies, project, save, store } = useApp();
  const [opened, setOpened] = useState<Partial<Appointment> | null>(null);

  // The quick action in the header links here with ?neu=1: open the empty
  // form and drop the parameter, so going back does not open it again.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (!params.has('neu')) return;
    setOpened({});
    setParams({}, { replace: true });
  }, [params, setParams]);
  const companyName = (id?: string | null) => companies.find((f) => f.id === id)?.name;

  const fields: Field[] = [
    { name: 'title', label: 'Was steht an?', required: true },
    { name: 'date', label: 'Datum', type: 'date', required: true, half: true },
    { name: 'lastDate', label: 'Bis, falls mehrtägig', type: 'date', half: true },
    { name: 'from', label: 'Uhrzeit, falls bekannt', type: 'time', half: true },
    { name: 'to', label: 'Uhrzeit bis', type: 'time', half: true, showWhen: (inputs) => !!inputs.from },
    { name: 'place', label: 'Ort' },
    {
      name: 'companyId',
      label: 'Firma',
      type: 'select',
      half: true,
      options: [...companies.map((f) => ({ value: f.id, label: f.name })), { value: NEW_COMPANY, label: '+ Neue Firma' }],
    },
    { name: 'tradeId', label: 'Gewerk', type: 'select', half: true, options: trades.map((g) => ({ value: g.id, label: g.name })) },
    // A company that is not in the list yet is created together with the appointment.
    { name: 'newCompany', label: 'Name der neuen Firma', required: true, half: true, showWhen: (inputs) => inputs.companyId === NEW_COMPANY },
    { name: 'newCompanyPhone', label: 'Telefon', type: 'tel', half: true, showWhen: (inputs) => inputs.companyId === NEW_COMPANY },
    { name: 'note', label: 'Notiz', type: 'textarea' },
  ];

  async function saveAppointment(form: Record<string, unknown>, before: Partial<Appointment>) {
    const { newCompany, newCompanyPhone, ...rest } = form;
    // Check the dates first, so a mistake there does not leave a new company behind.
    fromForm(rest);
    let companyId = rest.companyId;
    if (companyId === NEW_COMPANY) {
      if (!project) throw new Error('Kein Projekt gewählt.');
      const company = await store.create('Company', {
        name: String(newCompany).trim(),
        phone: newCompanyPhone ? String(newCompanyPhone) : null,
        group: project.group,
        projectId: project.id,
      });
      companyId = company.id;
    }
    await save('Appointment', before.id, fromForm({ ...rest, companyId }));
  }

  const upcoming = appointments.filter((t) => lastDayOf(t) >= today());
  const past = appointments.filter((t) => lastDayOf(t) < today()).reverse();

  // Group by calendar day; appointments is already sorted by time. One over
  // several days is listed once: on its first day, or today while it is running.
  const listedOn = (t: Appointment) => (dayOf(t.start) < today() ? today() : dayOf(t.start));
  const days = [...new Set(upcoming.map(listedOn))];

  const row = (t: Appointment) => (
    <li key={t.id}>
      <button type="button" className="row row--button" onClick={() => setOpened(t)}>
        <div className="row-when">
          {t.allDay || dayOf(t.start) < listedOn(t) ? (
            <span>{appointmentTime(t, listedOn(t))}</span>
          ) : (
            <>
              <strong>{formatTime(t.start)}</strong>
              {t.endTime && !isMultiDay(t) && <span>bis {formatTime(t.endTime)}</span>}
            </>
          )}
        </div>
        <div className="row-main">
          <strong>{t.title}</strong>
          <span>{[isMultiDay(t) && daySpan(t), companyName(t.companyId), t.place].filter(Boolean).join(', ')}</span>
        </div>
      </button>
    </li>
  );

  return (
    <>
      <PageTitle addLabel="Termin" onAdd={() => setOpened({})}>
        Termine
      </PageTitle>

      {upcoming.length === 0 && <Empty>Kein Termin geplant. Trag Besichtigungen, Lieferungen und Baubesprechungen hier ein.</Empty>}

      {days.map((day) => (
        <section key={day} className="block">
          <h2>
            {longDay(day)} <small>{relativeDay(day)}</small>
          </h2>
          <ul className="list">{upcoming.filter((t) => listedOn(t) === day).map(row)}</ul>
        </section>
      ))}

      {past.length > 0 && (
        <details className="block">
          <summary>Vergangene Termine ({past.length})</summary>
          <ul className="list">
            {past.map((t) => (
              <li key={t.id}>
                <button type="button" className="row row--button is-faded" onClick={() => setOpened(t)}>
                  <div className="row-main">
                    <strong>{t.title}</strong>
                    <span>{[isMultiDay(t) ? daySpan(t) : longDay(dayOf(t.start)), companyName(t.companyId)].filter(Boolean).join(', ')}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {opened && (
        <EntityForm
          title={opened.id ? 'Termin bearbeiten' : 'Neuer Termin'}
          fields={fields}
          value={toForm(opened)}
          onClose={() => setOpened(null)}
          onSave={(d) => saveAppointment(d, opened)}
          onDelete={opened.id ? () => store.remove('Appointment', opened.id!) : undefined}
        />
      )}
    </>
  );
}
