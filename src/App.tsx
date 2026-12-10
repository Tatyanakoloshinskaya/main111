import { useState, useEffect, useCallback } from 'react';

// ==================== TYPES ====================
interface Event {
  id: string;
  type: 'set' | 'sensor' | 'battery';
  datetime: string;
  place: string | null;
  note: string;
  created: string;
}

interface Settings {
  set_interval: number;
  sensor_interval: number;
  battery_interval: number;
  places: string[];
}

// ==================== CONSTANTS ====================
const DEFAULT_PLACES = [
  'Живот (левая сторона, верх)',
  'Живот (левая сторона, низ)',
  'Живот (правая сторона, верх)',
  'Живот (правая сторона, низ)',
  'Бедро (левое)',
  'Бедро (правое)',
  'Ягодица (левая)',
  'Ягодица (правая)',
  'Плечо (левое)',
  'Плечо (правое)',
];

const DEFAULT_SETTINGS: Settings = {
  set_interval: 72,
  sensor_interval: 240,
  battery_interval: 168,
  places: [...DEFAULT_PLACES],
};

const MONTH_NAMES = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
];

const MONTH_NAMES_GEN = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
];

const TYPE_ICONS: Record<string, string> = { set: '🔗', sensor: '📡', battery: '🔋' };
const TYPE_LABELS: Record<string, string> = { set: 'Инфузионный набор', sensor: 'Сенсор', battery: 'Батарейка' };

// ==================== HELPERS ====================
function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const data = localStorage.getItem(key);
    return data ? JSON.parse(data) : fallback;
  } catch {
    return fallback;
  }
}

function saveToStorage(key: string, data: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch (e) {
    console.error('Storage error:', e);
  }
}

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).substr(2);
}

function formatTimeRemaining(diff: number): string {
  if (diff <= 0) {
    const overHours = Math.abs(Math.floor(diff / (1000 * 60 * 60)));
    if (overHours < 1) return '⚠️ Просрочено!';
    return `⚠️ Просрочено на ${overHours}ч`;
  }
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  if (days > 0) return `${days}д ${hours}ч`;
  if (hours > 0) return `${hours}ч ${minutes}мин`;
  return `${minutes}мин`;
}

// ==================== MAIN APP ====================
export default function App() {
  const [events, setEvents] = useState<Event[]>(() => loadFromStorage('pump_events', []));
  const [settings, setSettings] = useState<Settings>(() => loadFromStorage('pump_settings', DEFAULT_SETTINGS));
  const [currentMonth, setCurrentMonth] = useState(new Date().getMonth());
  const [currentYear, setCurrentYear] = useState(new Date().getFullYear());
  const [selectedDate, setSelectedDate] = useState<string | null>(() => {
    const t = new Date();
    return `${t.getFullYear()}-${t.getMonth()}-${t.getDate()}`;
  });
  const [showAddModal, setShowAddModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<Event | null>(null);
  const [currentTime, setCurrentTime] = useState(new Date());

  // Save data on change
  useEffect(() => { saveToStorage('pump_events', events); }, [events]);
  useEffect(() => { saveToStorage('pump_settings', settings); }, [settings]);

  // Update time every minute
  useEffect(() => {
    const interval = setInterval(() => setCurrentTime(new Date()), 60000);
    return () => clearInterval(interval);
  }, []);

  // ==================== TIMER LOGIC ====================
  const getLastEvent = useCallback((type: string) => {
    return events
      .filter(e => e.type === type)
      .sort((a, b) => new Date(b.datetime).getTime() - new Date(a.datetime).getTime())[0] || null;
  }, [events]);

  const getTimeInfo = useCallback((type: string) => {
    const last = getLastEvent(type);
    if (!last) return null;
    const intervalHours = settings[`${type}_interval` as keyof Settings] as number;
    const lastDate = new Date(last.datetime);
    const nextDate = new Date(lastDate.getTime() + intervalHours * 60 * 60 * 1000);
    const diff = nextDate.getTime() - currentTime.getTime();
    const percent = Math.max(0, Math.min(100, (1 - diff / (intervalHours * 60 * 60 * 1000)) * 100));
    return { remaining: diff, nextDate, lastDate, percent };
  }, [getLastEvent, settings, currentTime]);

  // ==================== PLACE RECOMMENDATION ====================
  const getRecommendedPlace = useCallback(() => {
    const places = settings.places;
    if (places.length === 0) return null;

    const placeUsage: Record<string, Date | null> = {};
    places.forEach(p => { placeUsage[p] = null; });

    events
      .filter(e => e.type === 'set' && e.place)
      .sort((a, b) => new Date(b.datetime).getTime() - new Date(a.datetime).getTime())
      .forEach(e => {
        if (e.place && placeUsage[e.place] === null) {
          placeUsage[e.place] = new Date(e.datetime);
        }
      });

    // Find never used
    const neverUsed = places.filter(p => placeUsage[p] === null);
    if (neverUsed.length > 0) {
      return { place: neverUsed[0], reason: 'Никогда не использовалось' };
    }

    // Find least recently used
    let leastRecent = '';
    let leastRecentDate = new Date();
    Object.entries(placeUsage).forEach(([place, date]) => {
      if (date && date < leastRecentDate) {
        leastRecentDate = date;
        leastRecent = place;
      }
    });

    if (leastRecent) {
      const daysAgo = Math.floor((currentTime.getTime() - leastRecentDate.getTime()) / (1000 * 60 * 60 * 24));
      return { place: leastRecent, reason: `Последний раз ${daysAgo} дн. назад` };
    }

    return { place: places[0], reason: 'Рекомендация' };
  }, [settings.places, events, currentTime]);

  // ==================== CALENDAR LOGIC ====================
  const getCalendarDays = useCallback(() => {
    const firstDay = new Date(currentYear, currentMonth, 1);
    const lastDay = new Date(currentYear, currentMonth + 1, 0);
    let startDay = firstDay.getDay() - 1;
    if (startDay < 0) startDay = 6;

    const days: { day: number; month: number; year: number; isCurrentMonth: boolean }[] = [];

    // Previous month
    const prevLastDay = new Date(currentYear, currentMonth, 0).getDate();
    for (let i = startDay - 1; i >= 0; i--) {
      const d = prevLastDay - i;
      const m = currentMonth - 1 < 0 ? 11 : currentMonth - 1;
      const y = currentMonth - 1 < 0 ? currentYear - 1 : currentYear;
      days.push({ day: d, month: m, year: y, isCurrentMonth: false });
    }

    // Current month
    for (let d = 1; d <= lastDay.getDate(); d++) {
      days.push({ day: d, month: currentMonth, year: currentYear, isCurrentMonth: true });
    }

    // Next month
    const totalCells = days.length;
    const remaining = totalCells % 7 === 0 ? 0 : 7 - (totalCells % 7);
    for (let d = 1; d <= remaining; d++) {
      const m = currentMonth + 1 > 11 ? 0 : currentMonth + 1;
      const y = currentMonth + 1 > 11 ? currentYear + 1 : currentYear;
      days.push({ day: d, month: m, year: y, isCurrentMonth: false });
    }

    return days;
  }, [currentMonth, currentYear]);

  const getEventsForDay = useCallback((year: number, month: number, day: number) => {
    return events.filter(e => {
      const d = new Date(e.datetime);
      return d.getFullYear() === year && d.getMonth() === month && d.getDate() === day;
    });
  }, [events]);

  // ==================== ACTIONS ====================
  const addEvent = (type: 'set' | 'sensor' | 'battery', datetime: string, place: string, note: string) => {
    const newEvent: Event = {
      id: generateId(),
      type,
      datetime,
      place: type === 'set' ? place : null,
      note,
      created: new Date().toISOString(),
    };
    setEvents(prev => [...prev, newEvent]);
  };

  const deleteEvent = (id: string) => {
    setEvents(prev => prev.filter(e => e.id !== id));
    setShowDetailsModal(false);
  };

  // ==================== RENDER ====================
  return (
    <div className="min-h-screen pb-8">
      {/* Header */}
      <header className="sticky top-0 z-50 flex items-center justify-between px-5 py-4 bg-bg-secondary border-b border-border">
        <h1 className="text-lg font-bold">💉 Помпа-Календарь</h1>
        <button
          onClick={() => setShowSettingsModal(true)}
          className="text-2xl p-2 rounded-full hover:bg-white/10 transition-colors"
        >
          ⚙️
        </button>
      </header>

      {/* Timer Cards */}
      <div className="flex flex-col gap-2.5 p-4">
        {(['set', 'sensor', 'battery'] as const).map(type => {
          const timeInfo = getTimeInfo(type);
          const isUrgent = timeInfo && timeInfo.remaining < 6 * 60 * 60 * 1000;
          const lastSet = type === 'set' ? getLastEvent('set') : null;
          const barColors = { set: 'bg-accent-set', sensor: 'bg-accent-sensor', battery: 'bg-accent-battery' };

          return (
            <div
              key={type}
              onClick={() => setShowAddModal(true)}
              className={`flex items-center gap-3 bg-bg-card rounded-xl p-3.5 cursor-pointer transition-all active:scale-[0.98] border border-border hover:border-accent-blue relative overflow-hidden ${isUrgent ? 'animate-pulse-urgent border-accent-set' : ''}`}
            >
              <span className="text-3xl min-w-[45px] text-center">{TYPE_ICONS[type]}</span>
              <div className="flex-1">
                <div className="text-xs text-text-secondary">{TYPE_LABELS[type]}</div>
                <div className="text-base font-bold">
                  {timeInfo ? formatTimeRemaining(timeInfo.remaining) : 'Нет данных'}
                </div>
                {type === 'set' && lastSet?.place && (
                  <div className="text-xs text-text-secondary mt-0.5">📍 {lastSet.place}</div>
                )}
              </div>
              <div
                className={`absolute bottom-0 left-0 h-[3px] rounded-r ${barColors[type]} transition-all duration-500`}
                style={{ width: `${timeInfo ? timeInfo.percent : 0}%` }}
              />
            </div>
          );
        })}
      </div>

      {/* Calendar Navigation */}
      <div className="flex items-center justify-between px-5 py-2.5">
        <button
          onClick={() => {
            if (currentMonth === 0) { setCurrentMonth(11); setCurrentYear(y => y - 1); }
            else setCurrentMonth(m => m - 1);
          }}
          className="w-9 h-9 flex items-center justify-center rounded-full bg-bg-card border border-border text-sm hover:bg-accent-blue transition-colors"
        >
          ◀
        </button>
        <h2 className="text-base font-semibold capitalize">
          {MONTH_NAMES[currentMonth]} {currentYear}
        </h2>
        <button
          onClick={() => {
            if (currentMonth === 11) { setCurrentMonth(0); setCurrentYear(y => y + 1); }
            else setCurrentMonth(m => m + 1);
          }}
          className="w-9 h-9 flex items-center justify-center rounded-full bg-bg-card border border-border text-sm hover:bg-accent-blue transition-colors"
        >
          ▶
        </button>
      </div>

      {/* Calendar */}
      <div className="px-4">
        <div className="grid grid-cols-7 gap-1 mb-2">
          {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map(d => (
            <div key={d} className="text-center text-xs text-text-secondary font-semibold py-1">{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {getCalendarDays().map((dayInfo, idx) => {
            const today = new Date();
            const isToday = dayInfo.year === today.getFullYear() && dayInfo.month === today.getMonth() && dayInfo.day === today.getDate();
            const dateStr = `${dayInfo.year}-${dayInfo.month}-${dayInfo.day}`;
            const isSelected = selectedDate === dateStr;
            const dayEvents = getEventsForDay(dayInfo.year, dayInfo.month, dayInfo.day);

            return (
              <div
                key={idx}
                onClick={() => setSelectedDate(dateStr)}
                className={`aspect-square flex flex-col items-center justify-center rounded-lg text-sm cursor-pointer transition-all border gap-0.5
                  ${!dayInfo.isCurrentMonth ? 'opacity-30' : ''}
                  ${isToday ? 'border-accent-blue font-bold' : 'border-transparent'}
                  ${isSelected ? 'bg-accent-blue text-white' : 'bg-bg-card'}
                  hover:border-accent-blue`}
              >
                <span>{dayInfo.day}</span>
                <div className="flex gap-0.5 flex-wrap justify-center">
                  {dayEvents.map(e => (
                    <span
                      key={e.id}
                      className={`w-1.5 h-1.5 rounded-full ${
                        e.type === 'set' ? 'bg-accent-set' : e.type === 'sensor' ? 'bg-accent-sensor' : 'bg-accent-battery'
                      }`}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Legend */}
      <div className="flex justify-center gap-5 py-3 mx-4">
        {[
          { label: 'Набор', color: 'bg-accent-set' },
          { label: 'Сенсор', color: 'bg-accent-sensor' },
          { label: 'Батарейка', color: 'bg-accent-battery' },
        ].map(item => (
          <div key={item.label} className="flex items-center gap-1.5 text-xs text-text-secondary">
            <span className={`w-2.5 h-2.5 rounded-full ${item.color}`} />
            {item.label}
          </div>
        ))}
      </div>

      {/* Day Events */}
      <div className="mx-4 p-4 bg-bg-card rounded-xl border border-border min-h-[80px]">
        <h3 className="text-sm text-text-secondary mb-2.5">
          {selectedDate ? (() => {
            const [y, m, d] = selectedDate.split('-').map(Number);
            return `${d} ${MONTH_NAMES_GEN[m]} ${y}`;
          })() : 'Выберите день'}
        </h3>
        {selectedDate ? (() => {
          const [y, m, d] = selectedDate.split('-').map(Number);
          const dayEvents = getEventsForDay(y, m, d)
            .sort((a, b) => new Date(a.datetime).getTime() - new Date(b.datetime).getTime());

          if (dayEvents.length === 0) {
            return <p className="text-text-secondary text-xs py-2">Нет событий. Нажмите на карточку таймера для добавления.</p>;
          }

          return dayEvents.map(e => {
            const time = new Date(e.datetime).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
            return (
              <div
                key={e.id}
                onClick={() => { setSelectedEvent(e); setShowDetailsModal(true); }}
                className="flex items-center gap-2.5 p-2.5 bg-bg-secondary rounded-lg mb-2 cursor-pointer hover:bg-bg-modal transition-colors"
              >
                <span className="text-xl">{TYPE_ICONS[e.type]}</span>
                <div className="flex-1">
                  <div className="text-sm font-semibold">{TYPE_LABELS[e.type]}</div>
                  <div className="text-xs text-text-secondary">
                    {time} {e.place ? `• 📍 ${e.place}` : ''} {e.note ? `• ${e.note}` : ''}
                  </div>
                </div>
              </div>
            );
          });
        })() : null}
      </div>

      {/* Add Event Modal */}
      {showAddModal && (
        <AddEventModal
          settings={settings}
          getRecommendedPlace={getRecommendedPlace}
          onAdd={addEvent}
          onClose={() => setShowAddModal(false)}
        />
      )}

      {/* Settings Modal */}
      {showSettingsModal && (
        <SettingsModal
          settings={settings}
          onSave={setSettings}
          onClose={() => setShowSettingsModal(false)}
          onClearAll={() => { setEvents([]); setSettings(DEFAULT_SETTINGS); setShowSettingsModal(false); }}
        />
      )}

      {/* Details Modal */}
      {showDetailsModal && selectedEvent && (
        <div className="fixed inset-0 bg-black/70 z-[1000] flex items-end justify-center animate-fade-in" onClick={() => setShowDetailsModal(false)}>
          <div className="bg-bg-modal rounded-t-[20px] w-full max-w-[500px] max-h-[85vh] overflow-y-auto animate-slide-up" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center p-5 pb-2.5 sticky top-0 bg-bg-modal">
              <h3 className="text-lg font-semibold">Детали события</h3>
              <button onClick={() => setShowDetailsModal(false)} className="text-text-secondary text-2xl">✕</button>
            </div>
            <div className="px-5 pb-8">
              <div className="flex justify-between py-2.5 border-b border-border">
                <span className="text-text-secondary text-sm">Тип</span>
                <span className="font-semibold text-sm">{TYPE_ICONS[selectedEvent.type]} {TYPE_LABELS[selectedEvent.type]}</span>
              </div>
              <div className="flex justify-between py-2.5 border-b border-border">
                <span className="text-text-secondary text-sm">Дата</span>
                <span className="font-semibold text-sm">
                  {new Date(selectedEvent.datetime).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })}
                </span>
              </div>
              <div className="flex justify-between py-2.5 border-b border-border">
                <span className="text-text-secondary text-sm">Время</span>
                <span className="font-semibold text-sm">
                  {new Date(selectedEvent.datetime).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
              {selectedEvent.place && (
                <div className="flex justify-between py-2.5 border-b border-border">
                  <span className="text-text-secondary text-sm">Место</span>
                  <span className="font-semibold text-sm">📍 {selectedEvent.place}</span>
                </div>
              )}
              {selectedEvent.note && (
                <div className="flex justify-between py-2.5 border-b border-border">
                  <span className="text-text-secondary text-sm">Заметка</span>
                  <span className="font-semibold text-sm">{selectedEvent.note}</span>
                </div>
              )}
              <button
                onClick={() => { if (confirm('Удалить событие?')) deleteEvent(selectedEvent.id); }}
                className="w-full mt-5 py-3 rounded-xl bg-accent-set/20 text-accent-set border border-accent-set font-semibold text-sm"
              >
                🗑️ Удалить
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ==================== ADD EVENT MODAL ====================
function AddEventModal({ settings, getRecommendedPlace, onAdd, onClose }: {
  settings: Settings;
  getRecommendedPlace: () => { place: string; reason: string } | null;
  onAdd: (type: 'set' | 'sensor' | 'battery', datetime: string, place: string, note: string) => void;
  onClose: () => void;
}) {
  const [type, setType] = useState<'set' | 'sensor' | 'battery'>('set');
  const now = new Date();
  const [datetime, setDatetime] = useState(now.toISOString().slice(0, 16));
  const [place, setPlace] = useState('');
  const [note, setNote] = useState('');

  const recommendation = type === 'set' ? getRecommendedPlace() : null;

  useEffect(() => {
    if (recommendation && !place) {
      setPlace(recommendation.place);
    }
  }, [recommendation]);

  const handleSave = () => {
    if (!datetime) { alert('Укажите дату и время'); return; }
    onAdd(type, datetime, place, note);
    onClose();
  };

  const typeBtnClass = (t: string) => {
    const base = "flex-1 py-2.5 px-2 border-2 rounded-xl text-xs cursor-pointer transition-all text-center";
    const active = type === t;
    const colors = {
      set: active ? 'border-accent-set bg-accent-set/15' : 'border-border bg-bg-secondary',
      sensor: active ? 'border-accent-sensor bg-accent-sensor/15' : 'border-border bg-bg-secondary',
      battery: active ? 'border-accent-battery bg-accent-battery/15' : 'border-border bg-bg-secondary',
    };
    return `${base} ${colors[t as keyof typeof colors]}`;
  };

  return (
    <div className="fixed inset-0 bg-black/70 z-[1000] flex items-end justify-center animate-fade-in" onClick={onClose}>
      <div className="bg-bg-modal rounded-t-[20px] w-full max-w-[500px] max-h-[85vh] overflow-y-auto animate-slide-up" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center p-5 pb-2.5 sticky top-0 bg-bg-modal z-10">
          <h3 className="text-lg font-semibold">{TYPE_ICONS[type]} Смена: {TYPE_LABELS[type]}</h3>
          <button onClick={onClose} className="text-text-secondary text-2xl">✕</button>
        </div>
        <div className="px-5 pb-8">
          {/* Type Selector */}
          <div className="mb-4">
            <label className="block text-xs text-text-secondary mb-2 font-medium">Тип события</label>
            <div className="flex gap-2">
              <button className={typeBtnClass('set')} onClick={() => setType('set')}>🔗 Набор</button>
              <button className={typeBtnClass('sensor')} onClick={() => setType('sensor')}>📡 Сенсор</button>
              <button className={typeBtnClass('battery')} onClick={() => setType('battery')}>🔋 Батарейка</button>
            </div>
          </div>

          {/* Date/Time */}
          <div className="mb-4">
            <label className="block text-xs text-text-secondary mb-2 font-medium">Дата и время</label>
            <input
              type="datetime-local"
              value={datetime}
              onChange={e => setDatetime(e.target.value)}
              className="w-full p-3 bg-bg-secondary border border-border rounded-xl text-text-primary text-base outline-none focus:border-accent-blue transition-colors"
            />
          </div>

          {/* Place (for set) */}
          {type === 'set' && (
            <div className="mb-4">
              <label className="block text-xs text-text-secondary mb-2 font-medium">Место установки</label>
              {recommendation && (
                <div className="bg-accent-blue/15 border border-accent-blue rounded-xl p-3 mb-2.5">
                  <div className="text-xs font-semibold text-accent-blue">💡 Рекомендуемое место:</div>
                  <div className="text-base font-bold mt-1">{recommendation.place}</div>
                  <div className="text-xs text-text-secondary mt-1">{recommendation.reason}</div>
                </div>
              )}
              <select
                value={place}
                onChange={e => setPlace(e.target.value)}
                className="w-full p-3 bg-bg-secondary border border-border rounded-xl text-text-primary text-base outline-none focus:border-accent-blue transition-colors"
              >
                <option value="">-- Выберите место --</option>
                {settings.places.map(p => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
          )}

          {/* Note */}
          <div className="mb-4">
            <label className="block text-xs text-text-secondary mb-2 font-medium">Заметка (необязательно)</label>
            <input
              type="text"
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="Комментарий..."
              className="w-full p-3 bg-bg-secondary border border-border rounded-xl text-text-primary text-base outline-none focus:border-accent-blue transition-colors"
            />
          </div>

          <button
            onClick={handleSave}
            className="w-full py-3.5 bg-accent-blue text-white rounded-xl text-base font-semibold hover:opacity-90 transition-opacity"
          >
            💾 Сохранить
          </button>
        </div>
      </div>
    </div>
  );
}

// ==================== SETTINGS MODAL ====================
function SettingsModal({ settings, onSave, onClose, onClearAll }: {
  settings: Settings;
  onSave: (s: Settings) => void;
  onClose: () => void;
  onClearAll: () => void;
}) {
  const [setInterval, setSetInterval] = useState(settings.set_interval);
  const [sensorInterval, setSensorInterval] = useState(settings.sensor_interval);
  const [batteryInterval, setBatteryInterval] = useState(settings.battery_interval);
  const [places, setPlaces] = useState([...settings.places]);

  const handleSave = () => {
    onSave({
      set_interval: setInterval,
      sensor_interval: sensorInterval,
      battery_interval: batteryInterval,
      places: places.filter(p => p.trim()),
    });
    onClose();
  };

  const updatePlace = (index: number, value: string) => {
    setPlaces(prev => prev.map((p, i) => i === index ? value : p));
  };

  const removePlace = (index: number) => {
    setPlaces(prev => prev.filter((_, i) => i !== index));
  };

  const addPlace = () => {
    setPlaces(prev => [...prev, 'Новое место']);
  };

  return (
    <div className="fixed inset-0 bg-black/70 z-[1000] flex items-end justify-center animate-fade-in" onClick={onClose}>
      <div className="bg-bg-modal rounded-t-[20px] w-full max-w-[500px] max-h-[85vh] overflow-y-auto animate-slide-up" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center p-5 pb-2.5 sticky top-0 bg-bg-modal z-10">
          <h3 className="text-lg font-semibold">⚙️ Настройки</h3>
          <button onClick={onClose} className="text-text-secondary text-2xl">✕</button>
        </div>
        <div className="px-5 pb-8">
          <div className="mb-4">
            <label className="block text-xs text-text-secondary mb-2 font-medium">Интервал смены набора (часов)</label>
            <input
              type="number"
              value={setInterval}
              onChange={e => setSetInterval(Number(e.target.value))}
              min={24}
              max={168}
              className="w-full p-3 bg-bg-secondary border border-border rounded-xl text-text-primary text-base outline-none focus:border-accent-blue"
            />
          </div>
          <div className="mb-4">
            <label className="block text-xs text-text-secondary mb-2 font-medium">Интервал смены сенсора (часов)</label>
            <input
              type="number"
              value={sensorInterval}
              onChange={e => setSensorInterval(Number(e.target.value))}
              min={24}
              max={240}
              className="w-full p-3 bg-bg-secondary border border-border rounded-xl text-text-primary text-base outline-none focus:border-accent-blue"
            />
          </div>
          <div className="mb-4">
            <label className="block text-xs text-text-secondary mb-2 font-medium">Интервал смены батарейки (часов)</label>
            <input
              type="number"
              value={batteryInterval}
              onChange={e => setBatteryInterval(Number(e.target.value))}
              min={24}
              max={504}
              className="w-full p-3 bg-bg-secondary border border-border rounded-xl text-text-primary text-base outline-none focus:border-accent-blue"
            />
          </div>
          <div className="mb-4">
            <label className="block text-xs text-text-secondary mb-2 font-medium">Места установки наборов</label>
            {places.map((place, i) => (
              <div key={i} className="flex items-center gap-2 p-2 bg-bg-secondary rounded-lg mb-1.5">
                <input
                  type="text"
                  value={place}
                  onChange={e => updatePlace(i, e.target.value)}
                  className="flex-1 p-2 bg-bg-primary border border-border rounded-md text-text-primary text-sm outline-none"
                />
                <button onClick={() => removePlace(i)} className="text-accent-set text-lg px-2">✕</button>
              </div>
            ))}
            <button
              onClick={addPlace}
              className="w-full py-2.5 bg-bg-secondary border border-border rounded-xl text-sm mt-2 hover:bg-bg-card transition-colors"
            >
              + Добавить место
            </button>
          </div>
          <button
            onClick={handleSave}
            className="w-full py-3.5 bg-accent-blue text-white rounded-xl text-base font-semibold hover:opacity-90 transition-opacity"
          >
            💾 Сохранить
          </button>
          <button
            onClick={() => { if (confirm('Удалить ВСЕ данные? Это необратимо!')) onClearAll(); }}
            className="w-full py-3.5 mt-4 bg-accent-set/20 text-accent-set border border-accent-set rounded-xl text-sm font-semibold"
          >
            🗑️ Очистить все данные
          </button>
        </div>
      </div>
    </div>
  );
}
