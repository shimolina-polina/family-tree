import { Person } from '../types';
import { initialsOf } from '../utils/relationships';

interface AvatarProps {
  person: Pick<Person, 'firstName' | 'lastName' | 'color' | 'avatar'>;
  size?: number;
  className?: string;
}

export function Avatar({ person, size = 44, className = '' }: AvatarProps) {
  return (
    <div
      className={`avatar ${className}`}
      style={{
        width: size,
        height: size,
        minWidth: size,
        background: person.avatar ? '#EAE4D8' : `linear-gradient(145deg, ${person.color}, ${shade(person.color, -14)})`,
        fontSize: Math.max(10, Math.round(size * 0.34)),
      }}
      aria-hidden="true"
    >
      {person.avatar ? <img src={person.avatar} alt="" /> : <span>{initialsOf(person)}</span>}
    </div>
  );
}

function shade(hex: string, amount: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const num = parseInt(clean, 16);
  const r = Math.max(0, Math.min(255, (num >> 16) + amount));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 0xff) + amount));
  const b = Math.max(0, Math.min(255, (num & 0xff) + amount));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}
