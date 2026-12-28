import { HelpCircle, Keyboard, TreePine, Download, Lock } from 'lucide-react';
import { ModalShell } from './ModalShell';

interface HelpModalProps {
  onClose: () => void;
}

export function HelpModal({ onClose }: HelpModalProps) {
  return (
    <ModalShell title="Как пользоваться «Корнями»" subtitle="Короткая памятка о возможностях и горячих клавишах" icon={<HelpCircle size={19} />} width={680} onClose={onClose}>
      <div className="help-grid">
        <section className="help-card">
          <div className="help-card-head"><TreePine size={17} /> Работа с древом</div>
          <ul>
            <li>Нажмите на карточку, чтобы открыть биографию и быстрые кнопки добавления родственников.</li>
            <li>Кнопка <strong>«+»</strong> в углу карточки сразу открывает окно добавления родственника для этого человека.</li>
            <li><strong>Двойной клик</strong> по карточке открывает редактирование.</li>
            <li>Карточку можно перетаскивать по горизонтали в пределах её поколения — положение запоминается и сохраняется вместе с древом.</li>
            <li>К выбранному человеку можно прикреплять фото, сканы документов и другие файлы (до 25 МБ) — они хранятся на сервере и видны всем участникам комнаты.</li>
            <li>Колесо мыши меняет масштаб, перетаскивание фона двигает холст. На телефоне работают свайп и щипок.</li>
            <li>Кнопка <strong>«Перестроить»</strong> на нижней панели возвращает карточки к автоматической раскладке.</li>
            <li>Кнопка <strong>«Линия рода»</strong> на нижней панели выделяет прямых предков и потомков выбранного человека.</li>
            <li>Любого человека можно сделать <strong>центром древа</strong> — поколения и названия степеней родства пересчитаются.</li>
          </ul>
        </section>

        <section className="help-card">
          <div className="help-card-head"><Keyboard size={17} /> Горячие клавиши</div>
          <div className="shortcut-list">
            <div className="shortcut-row"><span>Поиск по людям</span><kbd>/</kbd></div>
            <div className="shortcut-row"><span>Добавить человека</span><kbd>N</kbd></div>
            <div className="shortcut-row"><span>Отменить действие</span><kbd>Ctrl / ⌘ + Z</kbd></div>
            <div className="shortcut-row"><span>Повторить действие</span><kbd>⇧ + Ctrl / ⌘ + Z</kbd></div>
            <div className="shortcut-row"><span>Удалить выбранного</span><kbd>Delete</kbd></div>
            <div className="shortcut-row"><span>Закрыть окно</span><kbd>Esc</kbd></div>
          </div>
        </section>

        <section className="help-card">
          <div className="help-card-head"><Download size={17} /> Форматы экспорта</div>
          <ul>
            <li><strong>GEDCOM (.ged)</strong> — мировой стандарт обмена генеалогическими данными. Подходит для Gramps, FamilySearch, MyHeritage, MacFamilyTree.</li>
            <li><strong>JSON</strong> — самый полный бэкап: сохраняет фото, цвета и все настройки. Рекомендуем для переноса в «Корни».</li>
            <li><strong>CSV</strong> — таблица для Excel и Google Таблиц (UTF-8 с BOM, разделитель «;»).</li>
            <li><strong>PNG и SVG</strong> — готовые изображения вашего древа для печати и отправки близким.</li>
          </ul>
        </section>

        <section className="help-card">
          <div className="help-card-head"><Lock size={17} /> Приватность и сохранение</div>
          <ul>
            <li>Все данные хранятся только в <code>localStorage</code> вашего браузера и не отправляются в интернет.</li>
            <li>Изменения сохраняются автоматически через долю секунды.</li>
            <li>Если вы откроете сайт с другого устройства или очистите данные браузера, локальные записи могут исчезнуть — регулярно скачивайте <strong>JSON-бэкап</strong>.</li>
          </ul>
        </section>
      </div>
    </ModalShell>
  );
}
