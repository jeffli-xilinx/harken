"""Keep root-level development tests out of the installed server package."""
from setuptools import setup
from setuptools.command.build_py import build_py


class RuntimeModules(build_py):
    def find_package_modules(self, package, package_dir):
        return [entry for entry in super().find_package_modules(package, package_dir)
                if not entry[1].startswith('test_') and entry[1] != 'setup']


setup(cmdclass={'build_py': RuntimeModules})
