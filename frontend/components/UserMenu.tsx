"use client";

// The avatar circle at the right of the top bar, and its menu: who is signed
// in, Settings, and Sign out. The keyboard and click-outside behaviour lives
// in useMenu.

import Link from "next/link";
import { Avatar } from "./ui/Avatar";
import { useAuth } from "@/lib/auth";
import { menuCardClass, menuItemClass, useMenu } from "@/lib/useMenu";

export function UserMenu() {
  const { user, signOut } = useAuth();
  const { open, close, wrapRef, buttonRef, menuRef, menuId, onButtonClick, onButtonKeyDown, onMenuKeyDown } = useMenu();

  // Same size as the avatar, so the top bar does not shift when it arrives.
  if (!user) return <span aria-hidden="true" className="block h-9 w-9 rounded-full bg-white/15" />;
  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={onButtonClick}
        onKeyDown={onButtonKeyDown}
        aria-label={`Account menu for ${user.full_name}`}
        // Lime fill with a navy letter: 12.6:1, and the lime circle stands
        // out on the navy bar.
        className="group rounded-full"
      >
        <Avatar user={user} size="lg" className="bg-lime font-brand text-navy group-hover:bg-lime-hover" />
      </button>

      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label="Account"
          onKeyDown={onMenuKeyDown}
          className={`${menuCardClass} w-64`}
        >
          {/* Who is signed in. Not a menu item: there is nothing to do with it. */}
          <div role="none" className="border-b border-line px-4 py-3">
            <p className="truncate font-medium text-ink">{user.full_name}</p>
            <p className="truncate text-sm text-muted">{user.email}</p>
          </div>
          <Link role="menuitem" tabIndex={-1} href="/settings" onClick={() => close(false)} className={menuItemClass}>
            Settings
          </Link>
          <button role="menuitem" tabIndex={-1} type="button" onClick={signOut} className={menuItemClass}>
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
