# The .rpm carries the files of the .deb. scripts/build-rpm.sh passes their
# directory as payload and the version as deb_version. openSUSE packages the
# bindings that Python loads apart from the libraries, which answer to
# Fedora's package names too. An "or" could pick the bare library, so those
# dependencies ask for openSUSE itself, which always has rpm-config-SUSE.
Name:           wordwarp
Version:        %{deb_version}
Release:        1
Summary:        Editor for warped text and layered effects
License:        Unlicense
URL:            https://github.com/L-K-M/WordWarp
Requires:       python3 >= 3.10
Requires:       python3-gobject
Requires:       (python3-gobject-cairo if rpm-config-SUSE else python3-cairo)
Requires:       (girepository-1_0 if rpm-config-SUSE else gobject-introspection)
Requires:       (typelib-1_0-Gtk-4_0 >= 4.10 if rpm-config-SUSE else gtk4 >= 4.10)
Requires:       (typelib-1_0-Adw-1 >= 1.4 if rpm-config-SUSE else libadwaita >= 1.4)
Requires:       (typelib-1_0-WebKit-6_0 >= 2.44 if rpm-config-SUSE else webkitgtk6.0 >= 2.44)
Requires:       adwaita-icon-theme
Requires:       (gdk-pixbuf-loader-rsvg if rpm-config-SUSE else librsvg2)

%description
Create text and stamp compositions with native GTK controls, editable effects,
animation and transparent PNG, APNG and GIF export. Bundled canvas resources
work offline without a local server.

%install
mkdir -p %{buildroot}
cp -a %{payload}/. %{buildroot}/

%files
%{_bindir}/wordwarp
%{_datadir}/wordwarp
%{_datadir}/applications/ch.lkmc.wordwarp.WordWarp.desktop
%{_datadir}/mime/packages/wordwarp.xml
%{_datadir}/icons/hicolor/scalable/apps/ch.lkmc.wordwarp.WordWarp.svg
%dir %{_datadir}/doc/wordwarp
%doc %{_datadir}/doc/wordwarp/README.md
%license %{_datadir}/doc/wordwarp/copyright
